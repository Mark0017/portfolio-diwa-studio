import { ForbiddenException, ServiceUnavailableException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { fakeConfig } from '../testing/fixtures';
import { OwnerGuard, type OwnerRequest } from './owner.guard';
import { SupabaseJwtService } from './supabase-jwt.service';

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SUPABASE_URL = 'https://project-ref.supabase.co';
const JWT_SECRET = 'legacy-jwt-secret-used-only-in-unit-tests-000000';

function contextFor(authorization?: string): { ctx: ExecutionContext; req: OwnerRequest } {
  const req = { headers: authorization ? { authorization } : {}, header: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : undefined) } as unknown as OwnerRequest;
  const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
  return { ctx, req };
}

function supabaseToken(sub: string | undefined, opts: { secret?: string; audience?: string; issuer?: string } = {}) {
  const jwt = new SignJWT({ role: 'authenticated', email: 'owner@example.com' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(opts.issuer ?? `${SUPABASE_URL}/auth/v1`)
    .setAudience(opts.audience ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime('1h');
  if (sub) jwt.setSubject(sub);
  return jwt.sign(new TextEncoder().encode(opts.secret ?? JWT_SECRET));
}

const config = fakeConfig({ supabaseUrl: SUPABASE_URL, supabaseJwtSecret: JWT_SECRET, ownerUserId: OWNER_ID });
const guard = new OwnerGuard(new SupabaseJwtService(config), config);

describe('OwnerGuard', () => {
  it('admits the configured owner and attaches the verified user', async () => {
    const { ctx, req } = contextFor(`Bearer ${await supabaseToken(OWNER_ID)}`);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.owner).toMatchObject({ id: OWNER_ID, email: 'owner@example.com' });
  });

  it('rejects other authenticated users (a valid session is not enough)', async () => {
    const { ctx } = contextFor(`Bearer ${await supabaseToken(OTHER_ID)}`);
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects missing, malformed and forged tokens', async () => {
    await expect(guard.canActivate(contextFor().ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(contextFor('Bearer not-a-jwt').ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    const forged = await supabaseToken(OWNER_ID, { secret: 'attacker-chosen-secret-0000000000000000' });
    await expect(guard.canActivate(contextFor(`Bearer ${forged}`).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects tokens from another project, for another audience, or without a subject', async () => {
    const tokens = await Promise.all([
      supabaseToken(OWNER_ID, { issuer: 'https://other-project.supabase.co/auth/v1' }),
      supabaseToken(OWNER_ID, { audience: 'anon' }),
      supabaseToken(undefined),
    ]);
    for (const token of tokens) {
      await expect(guard.canActivate(contextFor(`Bearer ${token}`).ctx)).rejects.toBeInstanceOf(UnauthorizedException);
    }
  });

  it('fails closed when the owner is not configured', async () => {
    const unconfigured = fakeConfig({ supabaseUrl: SUPABASE_URL, supabaseJwtSecret: JWT_SECRET });
    const g = new OwnerGuard(new SupabaseJwtService(unconfigured), unconfigured);
    const { ctx } = contextFor(`Bearer ${await supabaseToken(OWNER_ID)}`);
    await expect(g.canActivate(ctx)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
