import { describe, expect, it, vi } from 'vitest';
import { AGENT_FULL_INCLUDE } from './agent-loader.service';
import { fakeConfig } from '../testing/fixtures';
import { ModelKeysService } from './model-keys.service';

const text = { channel: 'TEXT' as const, provider: 'openai', model: 'gpt-6-luna' };
const apiKey = 'sk-test-key-is-not-real';
function setup(temporary = false) {
  const update = vi.fn();
  const findUnique = vi.fn();
  const updateMany = vi.fn(async () => ({ count: 0 }));
  const tx = { agent: { update }, agentModelKey: { findUnique, updateMany } };
  const prisma = { ...tx, $transaction: (run: (client: typeof tx) => Promise<void>) => run(tx) };
  const service = new ModelKeysService(prisma as never, fakeConfig({ embedSessionSecretIsTemporary: temporary }));
  return { service, findUnique, update, updateMany };
}

describe('model provider keys', () => {
  it('selects only non-secret metadata for admin and runtime views', () => {
    expect(AGENT_FULL_INCLUDE.modelKeys).toEqual({ select: { channel: true, model: true, provider: true } });
  });

  it('binds encrypted keys to the agent, provider and channel and refuses a missing or rotated key', async () => {
    const { service, findUnique, update } = setup();
    await service.save('a', { ...text, apiKey });
    expect(JSON.stringify(update.mock.calls)).not.toContain(apiKey);
    const stored = update.mock.calls[0][0].data.modelKeys.upsert.create;
    findUnique.mockResolvedValue(stored);
    expect(await service.read('a', text)).toBe(apiKey);
    await expect(service.read('b', text)).rejects.toThrow('unavailable');
    await expect(service.read('a', { ...text, provider: 'anthropic' })).rejects.toThrow('unavailable');
    findUnique.mockResolvedValue(null);
    await expect(service.read('a', text)).rejects.toThrow('unavailable');
  });

  it('does not silently reuse another provider’s key or accept a mismatched channel', async () => {
    const { service, updateMany, update } = setup();
    await expect(service.save('a', text)).rejects.toThrow('Enter your API key');
    expect(updateMany).toHaveBeenCalledWith({ where: { agentId: 'a', provider: 'openai', channel: 'TEXT' }, data: { model: text.model } });
    await expect(service.save('a', { ...text, model: 'not-allowed', apiKey })).rejects.toThrow('supported');
    await expect(service.save('a', { ...text, channel: 'VOICE', apiKey })).rejects.toThrow('supported');
    await expect(service.save('a', { ...text, apiKey: 'sk-ant-other-provider' })).rejects.toThrow('another provider');
    expect(update).not.toHaveBeenCalled();
  });

  it('updates the agent timestamp when reusing a key for a different model', async () => {
    const { service, updateMany, update } = setup();
    updateMany.mockResolvedValueOnce({ count: 1 });
    await service.save('a', text);
    expect(update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { updatedAt: expect.any(Date) } });
  });

  it('allows disconnecting just one channel even if the server secret has been lost', async () => {
    const { service, update } = setup(true);
    await expect(service.save('a', { ...text, apiKey })).rejects.toThrow('permanent');
    await service.save('a', { channel: 'TEXT', provider: 'default' });
    expect(update.mock.calls[0][0]).toMatchObject({ where: { id: 'a' }, data: { modelKeys: { deleteMany: { channel: 'TEXT' } } } });
  });
});
