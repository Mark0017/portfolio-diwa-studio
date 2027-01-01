import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CreateIntegrationDto, UpdateIntegrationDto } from './integrations.dto';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const check = (metatype: typeof CreateIntegrationDto | typeof UpdateIntegrationDto, body: unknown) =>
  pipe.transform(body, { type: 'body', metatype });

describe('integration requests', () => {
  it('keep the settings as they were sent', async () => {
    const body = { provider: 'github', settings: { token: 't', repository: 'a/b' } };
    expect(await check(CreateIntegrationDto, body)).toMatchObject(body);
  });

  it.each([
    [{ provider: 'github' }],
    [{ provider: 'github', settings: 'x' }],
    [{ provider: 'github', settings: ['x'] }],
    [{ provider: 'github', settings: {}, agentId: 'other' }],
    [{ provider: 'github', settings: {}, whenToUse: 'x'.repeat(501) }],
  ])('refuse %j', async (body) => {
    await expect(check(CreateIntegrationDto, body)).rejects.toThrow();
  });

  it('allow changing only whether it is on', async () => {
    expect(await check(UpdateIntegrationDto, { enabled: false })).toMatchObject({ enabled: false });
    await expect(check(UpdateIntegrationDto, { provider: 'slack' })).rejects.toThrow();
  });
});
