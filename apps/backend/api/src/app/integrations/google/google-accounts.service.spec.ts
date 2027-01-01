import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { SignJWT, UnsecuredJWT } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoogleAccount } from '../../../generated/prisma/client';
import { fakeConfig } from '../../testing/fixtures';
import type { OutboundRequest } from '../outbound-http';
import { GoogleAccessError } from '../provider-kit';
import { GOOGLE_SCOPES } from './google-access';
import { GoogleAccountsService } from './google-accounts.service';

const AGENT = '11111111-1111-4111-8111-111111111111';
const EMAIL = 'owner@example.com';
const CALENDAR = GOOGLE_SCOPES.calendar.join(' ');
const API = 'https://www.googleapis.com/calendar/v3/freeBusy';

/** The one row the service keeps, in memory. */
function fakeTable() {
  const table = {
    row: null as GoogleAccount | null,
    findUnique: async () => (table.row ? { ...table.row } : null),
    upsert: async ({ create, update }: { create: Partial<GoogleAccount>; update: Partial<GoogleAccount> }) =>
      (table.row = (table.row ? { ...table.row, ...update } : { needsReconnect: false, connectedAt: new Date(), updatedAt: new Date(), ...create }) as GoogleAccount),
    updateMany: async ({ where, data }: { where: Partial<GoogleAccount>; data: Partial<GoogleAccount> }) => {
      if (table.row && table.row.tokens === where.tokens) Object.assign(table.row, data);
    },
    deleteMany: async () => void (table.row = null),
  };
  return table;
}

describe('GoogleAccountsService', () => {
  let table: ReturnType<typeof fakeTable>;
  let sent: OutboundRequest[];
  let service: GoogleAccountsService;
  let tokenReply: (form: Record<string, string>) => { status?: number; json: unknown };
  let apiReply: (authorization: string) => { status?: number; json?: unknown };
  let issued: number;

  const config = {
    googleClientId: 'client-id',
    googleClientSecret: 'client-secret',
    googleRedirectUri: 'http://localhost:3000/api/admin/google/callback',
    embedSessionSecretIsTemporary: false,
  };
  const build = (over = {}) =>
    new GoogleAccountsService(
      { googleAccount: table } as never,
      {
        request: async (req: OutboundRequest) => {
          sent.push(req);
          const reply = req.url.endsWith('/token')
            ? tokenReply(req.form ?? {})
            : req.url.endsWith('/revoke') ? { json: {} } : apiReply(req.headers?.['Authorization'] ?? '');
          const { status = 200, json = {} } = reply as { status?: number; json?: unknown };
          return { status, ok: status < 300, text: JSON.stringify(json), json };
        },
      } as never,
      { log: vi.fn(async () => undefined) } as never,
      fakeConfig({ ...config, ...over }),
    );

  const grant = (scope = CALENDAR, over = {}) => ({
    json: {
      access_token: `access-${++issued}`,
      expires_in: 3600,
      refresh_token: 'refresh-secret',
      scope: `openid https://www.googleapis.com/auth/userinfo.email ${scope}`,
      id_token: new UnsecuredJWT({ email: EMAIL }).encode(),
      ...over,
    },
  });
  const to = (path: string) => sent.filter((req) => req.url.endsWith(path));

  beforeEach(() => {
    table = fakeTable();
    sent = [];
    issued = 0;
    tokenReply = () => grant();
    apiReply = () => ({});
    service = build();
  });
  afterEach(() => vi.useRealTimers());

  const start = async (access: 'calendar' | 'gmail' | 'sheets' | 'all-sheets' = 'calendar', origin?: string) =>
    new URL(await service.connectUrl({ agentId: AGENT, access }, origin));
  const connect = async (access: 'calendar' | 'gmail' = 'calendar') =>
    service.finish({ code: 'the-code', state: (await start(access)).searchParams.get('state') });

  describe('signing in', () => {
    it('asks Google only for what the app needs, on top of what was allowed before', async () => {
      const url = await start('gmail');
      expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        client_id: 'client-id',
        redirect_uri: 'http://localhost:3000/api/admin/google/callback',
        response_type: 'code',
        access_type: 'offline',
        include_granted_scopes: 'true',
        scope: 'openid email https://www.googleapis.com/auth/gmail.readonly',
      });
      expect(url.href).not.toContain('client-secret');
    });

    it('returns to the same agent and remembers the account', async () => {
      expect(await connect()).toBe(`http://localhost:4300/agents/${AGENT}/integrations?google=connected&access=calendar`);
      expect(to('/token')[0].form).toMatchObject({ code: 'the-code', client_secret: 'client-secret', grant_type: 'authorization_code' });
      expect(await service.status()).toMatchObject({ configured: true, account: { email: EMAIL, needsReconnect: false, access: ['calendar'] } });
    });

    it('stores the tokens encrypted and never sends them to the browser', async () => {
      await connect();
      expect(JSON.stringify([table.row, await service.status()])).not.toMatch(/refresh-secret|access-1|client-secret/);
    });

    it('only returns to an admin app it knows', async () => {
      const back = async (origin: string) => new URL(await service.finish({ code: 'c', state: (await start('calendar', origin)).searchParams.get('state') })).origin;
      service = build({ adminOrigins: ['http://localhost:4300', 'https://admin.example.com'] });
      expect(await back('https://admin.example.com')).toBe('https://admin.example.com');
      expect(await back('https://evil.example.com')).toBe('http://localhost:4300');
    });

    it.each([
      [{ error: 'access_denied' }, 'denied'],
      [{ error: 'client_user_mismatch' }, 'wrong-account'],
      [{ error: 'server_error' }, 'failed'],
      [{}, 'failed'],
    ])('comes back with a reason after %j', async (query, reason) => {
      const state = (await start()).searchParams.get('state');
      expect(await service.finish({ ...query, state })).toContain(`google=${reason}&`);
      expect(table.row).toBeNull();
    });

    it('says so when a box was left unticked on Google’s page', async () => {
      tokenReply = () => grant(GOOGLE_SCOPES.calendar[0]);
      expect(await connect()).toContain('google=missing&');
      expect((await service.status()).account?.access).toEqual([]);
    });

    it('says so when Google does not accept the code', async () => {
      tokenReply = () => ({ status: 400, json: { error: 'invalid_grant' } });
      expect(await connect()).toContain('google=failed&');
    });

    it('needs the Google variables and a lasting secret', async () => {
      service = build({ googleClientSecret: undefined });
      expect(await service.status()).toEqual({ configured: false, missing: ['GOOGLE_CLIENT_SECRET'], account: null });
      await expect(start()).rejects.toThrow(ServiceUnavailableException);
      service = build({ embedSessionSecretIsTemporary: true });
      expect((await service.status()).missing).toEqual(['EMBED_SESSION_SECRET']);
    });
  });

  describe('the state value', () => {
    it('works once', async () => {
      const state = (await start()).searchParams.get('state');
      expect(await service.finish({ code: 'c', state })).toContain('google=connected');
      expect(await service.finish({ code: 'c', state })).toContain('google=expired');
      expect(to('/token')).toHaveLength(1);
    });

    it('stops working after ten minutes', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const state = (await start()).searchParams.get('state');
      vi.setSystemTime(Date.now() + 11 * 60_000);
      expect(await service.finish({ code: 'c', state })).toContain('google=expired');
      expect(sent).toHaveLength(0);
    });

    it('is refused when it was altered, made up, signed with another key, or meant for something else', async () => {
      const [head, body, signature] = String((await start()).searchParams.get('state')).split('.');
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
      const altered = Buffer.from(JSON.stringify({ ...claims, origin: 'https://evil.example.com' })).toString('base64url');
      const sign = (secret: string, audience: string) =>
        new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setAudience(audience).sign(new TextEncoder().encode(secret));
      const forged = await sign('another-secret-that-is-at-least-32-characters', 'google-sign-in');
      const visitor = await sign(fakeConfig().embedSessionSecret, 'public-agent-session');
      for (const state of [undefined, '', 'x', `${head}.${altered}.${signature}`, forged, visitor]) {
        await expect(service.finish({ code: 'c', state })).rejects.toThrow(BadRequestException);
      }
      expect(sent).toHaveLength(0);
    });
  });

  describe('calling Google', () => {
    const call = () => service.request({ method: 'POST', url: API }, 'calendar');
    const hour = 61 * 60_000;

    it('uses the token it has, and renews it once when it runs out', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      await connect();
      await call();
      expect(to('/freeBusy')[0].headers).toMatchObject({ Authorization: 'Bearer access-1' });
      vi.setSystemTime(Date.now() + hour);
      await Promise.all([call(), call(), call()]);
      expect(to('/token').slice(1).map((req) => req.form?.['grant_type'])).toEqual(['refresh_token']);
      expect(to('/freeBusy').at(-1)?.headers).toMatchObject({ Authorization: 'Bearer access-2' });
    });

    it('still works after the server restarts', async () => {
      await connect();
      service = build();
      await call();
      expect(to('/token')[1].form).toMatchObject({ refresh_token: 'refresh-secret' });
    });

    it('renews a token that Google stopped accepting early', async () => {
      await connect();
      apiReply = (authorization) => (authorization === 'Bearer access-1' ? { status: 401 } : { json: { fine: true } });
      expect((await call()).json).toEqual({ fine: true });
    });

    it('asks the owner to reconnect once access was revoked, and stops trying', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      await connect();
      vi.setSystemTime(Date.now() + hour);
      tokenReply = () => ({ status: 400, json: { error: 'invalid_grant' } });
      await expect(call()).rejects.toThrow('Reconnect Google');
      expect((await service.status()).account).toMatchObject({ email: EMAIL, needsReconnect: true });
      const before = sent.length;
      await expect(call()).rejects.toThrow(GoogleAccessError);
      expect(sent).toHaveLength(before);
      // Revoking took back everything, so what was allowed before is asked for again.
      expect((await start('gmail')).searchParams.get('scope')?.split(' ')).toEqual(['openid', 'email', ...GOOGLE_SCOPES.gmail, ...GOOGLE_SCOPES.calendar]);
      tokenReply = () => grant();
      await connect();
      expect((await service.status()).account?.needsReconnect).toBe(false);
      expect((await start('gmail')).searchParams.get('scope')?.split(' ')).toEqual(['openid', 'email', ...GOOGLE_SCOPES.gmail]);
      await expect(call()).resolves.toMatchObject({ ok: true });
    });

    it('does not ask to reconnect because Google was briefly away', async () => {
      await connect();
      service = build();
      tokenReply = () => ({ status: 503, json: null });
      await expect(call()).rejects.toThrow('try again');
      expect((await service.status()).account?.needsReconnect).toBe(false);
    });

    it('refuses what was not allowed, without calling Google', async () => {
      await expect(call()).rejects.toThrow('Connect Google');
      await connect('calendar');
      sent = [];
      await expect(service.request({ method: 'GET', url: API }, 'gmail')).rejects.toThrow('Gmail');
      await expect(service.require('gmail')).rejects.toThrow(GoogleAccessError);
      expect(sent).toHaveLength(0);
    });

    it('never sends the token anywhere but to Google', async () => {
      await connect();
      sent = [];
      for (const url of ['https://example.com/x', 'https://googleapis.com.evil.example/x']) {
        await expect(service.request({ method: 'GET', url }, 'calendar')).rejects.toThrow();
      }
      expect(sent).toHaveLength(0);
    });
  });

  it('disconnects here and at Google', async () => {
    await connect();
    expect(await service.disconnect()).toEqual({ revoked: true });
    expect(to('/revoke')[0].form).toEqual({ token: 'refresh-secret' });
    expect((await service.status()).account).toBeNull();
    await expect(service.request({ method: 'GET', url: API }, 'calendar')).rejects.toThrow('Connect Google');
  });
});
