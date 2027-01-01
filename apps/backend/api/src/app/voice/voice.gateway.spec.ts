import { HttpException } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import type { RuntimeAgent } from '../agents/agent-loader.service';
import { sanitizeVoice } from '../agents/agent-settings';
import type { DeploymentAccessService } from '../deployments/deployment-access.service';
import type { SessionTokenService } from '../deployments/session-token.service';
import type { DeploymentTarget, SessionClaims } from '../deployments/deployment.types';
import { fakeConfig, makeAgent, testRegistry } from '../testing/fixtures';
import { VoiceGateway } from './voice.gateway';

type Authorize = (
  message: { type: 'start'; token: string; conversationId?: unknown },
  req: IncomingMessage,
) => Promise<{ source: string; conversationId?: string }>;

/** A gateway whose token and access checks return fixed answers; only `authorize` is exercised. */
function gatewayFor(target: DeploymentTarget, agent: RuntimeAgent): Authorize {
  const claims: SessionClaims = { agentId: agent.id, target, origin: 'https://example.com', sessionId: 's1' };
  const tokens = { verify: async () => claims } as unknown as SessionTokenService;
  const access = { assertPublicAccess: async () => agent } as unknown as DeploymentAccessService;
  const none = null as never;
  const gateway = new VoiceGateway(fakeConfig(), tokens, access, none, none, none, none, none, none, none, none);
  const authorize = (gateway as unknown as { authorize: Authorize }).authorize;
  return authorize.bind(gateway);
}

const req = { headers: {}, socket: {} } as IncomingMessage;

async function errorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    const body = (error as HttpException).getResponse() as { code?: string };
    return body.code;
  }
}

describe('VoiceGateway.authorize', () => {
  it('records a failed provider connection and keeps its error and key out of the socket', async () => {
    const key = 'fake-credential';
    const agent = makeAgent({ modelKeys: [{ channel: 'VOICE', provider: 'google', model: null }] });
    const record = vi.fn();
    const connectLive = vi.fn().mockRejectedValue(new Error('Unsafe service error ' + key));
    const gateway = new VoiceGateway(
      fakeConfig(), { verify: async () => ({ target: 'embed', agentId: agent.id }) } as never,
      { assertPublicAccess: async () => agent } as never, null as never, null as never,
      { resolveLiveModel: () => ({ id: agent.config.voice.liveModel }), connectLive } as never,
      { hasKnowledge: async () => false } as never, { startOrResume: async () => ({ id: 'conv' }) } as never,
      { record } as never, { toolsFor: async () => null } as never, { read: async () => key } as never,
    );
    const ws = { readyState: 1, OPEN: 1, send: vi.fn(), close: vi.fn() };
    await gateway['startSession'](ws as never, req, { type: 'start', token: 't' }, () => undefined);
    expect(connectLive).toHaveBeenCalledWith(agent.config.voice.liveModel, expect.any(Object), expect.any(Object), key);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ agentId: agent.id, success: false, type: 'VOICE_SESSION' }));
    expect(ws.close).toHaveBeenCalledWith(4500);
    expect(ws.send.mock.calls[0][0]).not.toContain(key);
  });

  it('allows voice in the chat embed when the agent has voice enabled', async () => {
    const authorize = gatewayFor('embed', makeAgent());
    await expect(authorize({ type: 'start', token: 't' }, req)).resolves.toMatchObject({ source: 'EMBED' });
  });

  it('rejects voice in the chat embed when the agent has voice turned off', async () => {
    const agent = makeAgent({ config: { voice: sanitizeVoice({ enabled: false }, testRegistry) } });
    expect(await errorCode(gatewayFor('embed', agent)({ type: 'start', token: 't' }, req))).toBe('VOICE_DISABLED');
  });

  it("passes the widget's chat conversation on, so voice continues it", async () => {
    const authorize = gatewayFor('embed', makeAgent());
    const params = await authorize({ type: 'start', token: 't', conversationId: 'c-123' }, req);
    expect(params.conversationId).toBe('c-123');
  });

  it('ignores a conversation id that is not a string', async () => {
    const authorize = gatewayFor('embed', makeAgent());
    const params = await authorize({ type: 'start', token: 't', conversationId: { $ne: null } }, req);
    expect(params.conversationId).toBeUndefined();
  });
});
