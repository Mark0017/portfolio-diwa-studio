import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { decodeJwt } from 'jose';
import type { GoogleAccount } from '../../../generated/prisma/client';
import { ActivityService } from '../../activity/activity.service';
import { isOriginAllowed } from '../../common/utils/domains';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { IntegrationError, OutboundHttp, type OutboundRequest, type OutboundResponse } from '../outbound-http';
import { GoogleAccessError, record, type GoogleClient } from '../provider-kit';
import { openSettings, sealSettings } from '../settings-cipher';
import { accessLabel, GOOGLE_ACCESS, GOOGLE_SCOPES, hasAccess, type GoogleAccess } from './google-access';
import { GoogleStates, type SignInStart } from './google-state';

const SIGN_IN = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKENS = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
/** The one row. Google's Personal mode allows one account, and every agent shares it. */
const ID = 'owner';
/** Renews a token this long before it runs out, so it does not run out on the way. */
const EARLY_MS = 60_000;
const RECONNECT = 'Reconnect Google: access was revoked or has expired.';

const KNOWN_SCOPES: readonly string[] = Object.values(GOOGLE_SCOPES).flat();

/** How a sign-in ended, for the Integrations tab to explain. */
export type SignInResult = 'connected' | 'missing' | 'denied' | 'wrong-account' | 'expired' | 'failed';

/** The Google account the owner connected: signing in, keeping access alive, and calling Google with it. */
@Injectable()
export class GoogleAccountsService implements GoogleClient {
  private readonly logger = new Logger(GoogleAccountsService.name);
  private readonly states: GoogleStates;
  /** Access tokens last about an hour, so they are not stored. */
  private token: { value: string; renewAt: number } | null = null;
  /** Calls that need a new token at the same time share one renewal. */
  private renewing: Promise<string> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly http: OutboundHttp,
    private readonly activity: ActivityService,
    private readonly config: AppConfigService,
  ) {
    this.states = new GoogleStates(config.embedSessionSecret);
  }

  // ----------------------------------------------------------------- owner

  /** What the admin app shows. Never contains tokens or the client's details. */
  async status() {
    const missing = this.missing();
    const account = missing.length ? null : await this.account();
    return {
      configured: !missing.length,
      /** Server variables that still have to be set. */
      missing,
      account: account && {
        email: account.email,
        needsReconnect: account.needsReconnect,
        access: GOOGLE_ACCESS.filter((access) => hasAccess(account.scopes, access)),
        connectedAt: account.connectedAt,
      },
    };
  }

  /** Where to send the owner to allow `access`. */
  async connectUrl(start: Omit<SignInStart, 'origin'>, origin?: string): Promise<string> {
    const missing = this.missing();
    if (missing.length) throw new ServiceUnavailableException(`Set ${missing.join(' and ')} on the server first.`);
    const known = origin && isOriginAllowed(origin, this.config.adminOrigins);
    const state = await this.states.issue({ ...start, origin: known ? new URL(origin).origin : this.config.adminOrigins[0] });
    const account = await this.account();
    // Ending access takes back everything, so the other apps have to be allowed again as well.
    const again = account?.needsReconnect ? account.scopes.filter((scope) => KNOWN_SCOPES.includes(scope)) : [];
    return `${SIGN_IN}?${new URLSearchParams({
      client_id: this.config.googleClientId ?? '',
      redirect_uri: this.config.googleRedirectUri,
      response_type: 'code',
      scope: [...new Set(['openid', 'email', ...GOOGLE_SCOPES[start.access], ...again])].join(' '),
      // Both are needed to be given a refresh token every time.
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
      ...(account ? { login_hint: account.email } : {}),
    })}`;
  }

  /** Handles Google's redirect and returns the address of the tab the owner started from. */
  async finish(query: Record<string, unknown>): Promise<string> {
    const redeemed = await this.states.redeem(query['state']);
    if (!redeemed) {
      throw new BadRequestException('This Google sign-in link is not valid. Go back to the agent’s Integrations tab and connect again.');
    }
    const { start, fresh } = redeemed;
    const result = fresh ? await this.signIn(query, start.access) : 'expired';
    return `${start.origin}/agents/${start.agentId}/integrations?${new URLSearchParams({ google: result, access: start.access })}`;
  }

  /** The calendars the owner can book in. */
  async calendars(): Promise<Array<{ id: string; name: string; primary: boolean }>> {
    const url = 'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=owner&maxResults=250';
    const response = await this.request({ method: 'GET', url }, 'calendar').catch((error: Error) => {
      throw error instanceof IntegrationError ? new BadRequestException(error.message) : error;
    });
    if (!response.ok) throw new BadRequestException('Google did not return your calendars. Try again later.');
    const items = record(response.json)['items'];
    return (Array.isArray(items) ? items.map(record) : []).map((item) => ({
      id: item['primary'] ? 'primary' : String(item['id']),
      name: String(item['summaryOverride'] ?? item['summary'] ?? item['id']),
      primary: item['primary'] === true,
    }));
  }

  /** Forgets the account here and asks Google to end the access. */
  async disconnect(): Promise<{ revoked: boolean }> {
    const account = await this.account();
    if (!account) return { revoked: true };
    const token = this.refreshToken(account);
    await this.prisma.googleAccount.deleteMany({ where: { id: ID } });
    this.token = null;
    await this.activity.log('google.disconnected', 'google', ID, 'Disconnected Google');
    if (!token) return { revoked: false };
    const revoked = await this.http.request({ method: 'POST', url: REVOKE, form: { token } }).then(({ ok }) => ok, () => false);
    return { revoked };
  }

  // --------------------------------------------------------------- calling

  async require(access: GoogleAccess): Promise<void> {
    await this.ready(access);
  }

  async request(request: OutboundRequest, access: GoogleAccess): Promise<OutboundResponse> {
    if (!new URL(request.url).hostname.endsWith('.googleapis.com')) throw new IntegrationError('This is not a Google address.');
    const account = await this.ready(access);
    const send = (token: string) =>
      this.http.request({ ...request, headers: { ...request.headers, Authorization: `Bearer ${token}` } });
    const token = await this.accessToken(account);
    const response = await send(token);
    if (response.status !== 401) return response;
    // Google can end a token early. A new one tells whether access itself has ended.
    const second = await send(await this.accessToken(account, token));
    if (second.status !== 401) return second;
    await this.markEnded(account);
    throw new GoogleAccessError(RECONNECT);
  }

  // --------------------------------------------------------------- helpers

  private missing(): string[] {
    return [
      ...(this.config.googleClientId ? [] : ['GOOGLE_CLIENT_ID']),
      ...(this.config.googleClientSecret ? [] : ['GOOGLE_CLIENT_SECRET']),
      // Without a lasting secret, a restart would make the saved sign-in unreadable.
      ...(this.config.embedSessionSecretIsTemporary ? ['EMBED_SESSION_SECRET'] : []),
    ];
  }

  private account(): Promise<GoogleAccount | null> {
    return this.prisma.googleAccount.findUnique({ where: { id: ID } });
  }

  private async ready(access: GoogleAccess): Promise<GoogleAccount> {
    const missing = this.missing();
    if (missing.length) throw new GoogleAccessError(`Google is not set up on the server (${missing.join(', ')}).`);
    const account = await this.account();
    if (!account) throw new GoogleAccessError('Connect Google in the agent’s Integrations tab first.');
    if (account.needsReconnect) throw new GoogleAccessError(RECONNECT);
    if (!hasAccess(account.scopes, access)) throw new GoogleAccessError(`Reconnect Google and allow access to ${accessLabel(access)}.`);
    return account;
  }

  private async signIn(query: Record<string, unknown>, access: GoogleAccess): Promise<SignInResult> {
    if (query['error'] === 'access_denied') return 'denied';
    if (query['error'] === 'client_user_mismatch' || query['error'] === 'org_internal') return 'wrong-account';
    if (query['error'] || typeof query['code'] !== 'string') return 'failed';
    try {
      const response = await this.askForTokens({
        code: query['code'],
        redirect_uri: this.config.googleRedirectUri,
        grant_type: 'authorization_code',
      });
      const reply = record(response.json);
      if (!response.ok) throw new Error(`Google answered ${response.status} ${String(reply['error'] ?? '')}`);
      await this.remember(reply);
      return hasAccess(scopesOf(reply), access) ? 'connected' : 'missing';
    } catch (error) {
      this.logger.warn(`Google sign-in failed: ${(error as Error).message}`);
      return 'failed';
    }
  }

  private async remember(reply: Record<string, unknown>): Promise<void> {
    // The ID token came straight from Google over HTTPS, so its signature does not have to be checked.
    const email = decodeJwt(String(reply['id_token']))['email'];
    if (typeof email !== 'string') throw new Error('Google did not say which account this is.');
    const known = await this.account();
    const refreshToken = reply['refresh_token'] ?? (known?.email === email ? this.refreshToken(known) : null);
    if (typeof refreshToken !== 'string') throw new Error('Google did not allow access while the owner is away.');
    const data = {
      email,
      scopes: scopesOf(reply),
      tokens: sealSettings({ refreshToken }, this.secret()),
      needsReconnect: false,
      connectedAt: new Date(),
    };
    await this.prisma.googleAccount.upsert({ where: { id: ID }, create: { id: ID, ...data }, update: data });
    this.keep(reply);
    await this.activity.log('google.connected', 'google', ID, `Connected Google account ${email}`);
  }

  /** A token that works now. `rejected` is one that Google has just refused. */
  private accessToken(account: GoogleAccount, rejected?: string): Promise<string> {
    if (this.token && this.token.value !== rejected && this.token.renewAt > Date.now()) return Promise.resolve(this.token.value);
    this.renewing ??= this.renew(account).finally(() => (this.renewing = null));
    return this.renewing;
  }

  private async renew(account: GoogleAccount): Promise<string> {
    const refreshToken = this.refreshToken(account);
    if (!refreshToken) throw new GoogleAccessError('Reconnect Google: the saved sign-in can no longer be read.');
    const response = await this.askForTokens({ refresh_token: refreshToken, grant_type: 'refresh_token' });
    const reply = record(response.json);
    if (response.ok && typeof reply['access_token'] === 'string') return this.keep(reply);
    if (reply['error'] === 'invalid_grant') {
      await this.markEnded(account);
      throw new GoogleAccessError(RECONNECT);
    }
    if (response.status === 401 || reply['error'] === 'unauthorized_client') {
      throw new IntegrationError('Google did not accept GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.');
    }
    throw new IntegrationError('Google did not answer as expected. Please try again later.');
  }

  private askForTokens(form: Record<string, string>): Promise<OutboundResponse> {
    return this.http.request({
      method: 'POST',
      url: TOKENS,
      form: { client_id: this.config.googleClientId ?? '', client_secret: this.config.googleClientSecret ?? '', ...form },
    });
  }

  private keep(reply: Record<string, unknown>): string {
    const value = String(reply['access_token']);
    this.token = { value, renewAt: Date.now() + Number(reply['expires_in'] ?? 0) * 1000 - EARLY_MS };
    return value;
  }

  private async markEnded(account: GoogleAccount): Promise<void> {
    this.token = null;
    // Only the sign-in that was refused: the owner may have reconnected in the meantime.
    await this.prisma.googleAccount.updateMany({ where: { id: ID, tokens: account.tokens }, data: { needsReconnect: true } });
  }

  private refreshToken(account: GoogleAccount): string | null {
    try {
      return openSettings(account.tokens, this.secret())['refreshToken'] ?? null;
    } catch {
      this.logger.warn('The saved Google sign-in cannot be read. Was EMBED_SESSION_SECRET changed?');
      return null;
    }
  }

  private secret(): string {
    return `${this.config.embedSessionSecret}:google-account`;
  }
}

const scopesOf = (reply: Record<string, unknown>) => String(reply['scope'] ?? '').split(' ').filter(Boolean);
