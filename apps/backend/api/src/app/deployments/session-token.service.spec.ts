import { UnauthorizedException } from '@nestjs/common';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { fakeConfig } from '../testing/fixtures';
import { SessionTokenService } from './session-token.service';

const claims = {
  agentId: '11111111-1111-4111-8111-111111111111',
  target: 'embed' as const,
  origin: 'https://example.com',
  sessionId: 'visitor_abc12345',
};

function code(error: unknown): string | undefined {
  return ((error as UnauthorizedException).getResponse() as { code?: string }).code;
}

describe('SessionTokenService', () => {
  const service = new SessionTokenService(fakeConfig());

  it('round-trips the bound claims', async () => {
    const { token, expiresAt } = await service.sign(claims);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
    await expect(service.verify(token)).resolves.toEqual(claims);
  });

  it('requires a token', async () => {
    const error = await service.verify(undefined).catch((e) => e);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(code(error)).toBe('SESSION_REQUIRED');
  });

  it('rejects tokens signed with another secret', async () => {
    const other = new SessionTokenService(fakeConfig({ embedSessionSecret: 'another-secret-that-is-also-32-characters!!' }));
    const { token } = await other.sign(claims);
    expect(code(await service.verify(token).catch((e) => e))).toBe('SESSION_EXPIRED');
  });

  it('rejects tampered tokens', async () => {
    const { token } = await service.sign(claims);
    const [header, payload, signature] = token.split('.');
    const forged = JSON.parse(Buffer.from(payload, 'base64url').toString());
    forged.aid = '22222222-2222-4222-8222-222222222222';
    const tampered = [header, Buffer.from(JSON.stringify(forged)).toString('base64url'), signature].join('.');
    expect(code(await service.verify(tampered).catch((e) => e))).toBe('SESSION_EXPIRED');
  });

  it('rejects expired tokens and tokens for another audience or target', async () => {
    const key = new TextEncoder().encode(fakeConfig().embedSessionSecret);
    const base = () =>
      new SignJWT({ aid: claims.agentId, dep: 'embed', org: claims.origin })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(claims.sessionId)
        .setIssuer('portfolio-ai-agent');

    const expired = await base().setAudience('public-agent-session').setIssuedAt(1).setExpirationTime(2).sign(key);
    const wrongAudience = await base().setAudience('something-else').setExpirationTime('1h').sign(key);
    const badTarget = await new SignJWT({ aid: claims.agentId, dep: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sessionId)
      .setIssuer('portfolio-ai-agent')
      .setAudience('public-agent-session')
      .setExpirationTime('1h')
      .sign(key);

    for (const token of [expired, wrongAudience, badTarget]) {
      expect(code(await service.verify(token).catch((e) => e))).toBe('SESSION_EXPIRED');
    }
  });
});
