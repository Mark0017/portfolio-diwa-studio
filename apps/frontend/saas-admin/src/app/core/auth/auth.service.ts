import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { Subject, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { OwnerProfile } from '../../shared/models';
import { apiErrorMessage } from '../http/api-error';

/** Why the owner was sent back to the login page. */
export type AuthNotice = 'expired' | 'forbidden' | 'signed-out';

export type OwnerCheck = 'ok' | 'unauthenticated' | 'forbidden' | 'unreachable';

/**
 * Supabase session + owner verification. The guard and this service are UX only:
 * the backend checks the token's user id against OWNER_USER_ID on every request.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly configured = !!environment.supabaseUrl && !!environment.supabaseAnonKey;
  readonly client: SupabaseClient | null = this.configured
    ? createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      })
    : null;

  readonly session = signal<Session | null>(null);
  readonly profile = signal<OwnerProfile | null>(null);
  readonly notice = signal<AuthNotice | null>(null);
  /** Set when the API could not confirm access for a reason other than auth (down, misconfigured). */
  readonly apiIssue = signal<string | null>(null);

  readonly email = computed(() => this.profile()?.email ?? this.session()?.user.email ?? null);
  readonly displayName = computed(() => this.profile()?.displayName || this.email() || 'Owner');

  /** Emits the new access token whenever Supabase refreshes the session. */
  readonly tokenRefreshed$ = new Subject<string>();

  private readonly ready: Promise<void>;
  private verifiedUserId: string | null = null;
  private pendingCheck: Promise<OwnerCheck> | null = null;
  private signingOut = false;

  constructor() {
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    if (!this.client) return;
    try {
      const { data } = await this.client.auth.getSession();
      this.session.set(data.session);
    } catch {
      this.session.set(null);
    }
    this.client.auth.onAuthStateChange((event, session) => {
      this.session.set(session);
      if (event === 'TOKEN_REFRESHED' && session) this.tokenRefreshed$.next(session.access_token);
      if (event === 'SIGNED_OUT') this.clearOwner();
    });
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  /** Current access token; supabase-js refreshes it first when it is about to expire. */
  async accessToken(): Promise<string | null> {
    if (!this.client) return null;
    await this.ready;
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async signIn(email: string, password: string): Promise<string | null> {
    if (!this.client) return 'Supabase is not configured.';
    this.notice.set(null);
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) {
      return error.message === 'Invalid login credentials' ? 'That email and password combination is not correct.' : error.message;
    }
    this.session.set(data.session);
    return null;
  }

  /** Confirms owner access via GET /admin/me, cached for the current session. */
  verifyOwner(): Promise<OwnerCheck> {
    this.pendingCheck ??= this.runOwnerCheck().finally(() => (this.pendingCheck = null));
    return this.pendingCheck;
  }

  private async runOwnerCheck(): Promise<OwnerCheck> {
    await this.ready;
    const user = this.session()?.user;
    if (!user) return 'unauthenticated';
    if (this.verifiedUserId === user.id && this.profile()) return 'ok';
    try {
      const me = await firstValueFrom(this.http.get<OwnerProfile>(`${environment.apiUrl}/admin/me`));
      this.profile.set(me);
      this.verifiedUserId = user.id;
      this.apiIssue.set(null);
      return 'ok';
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 401) return 'unauthenticated';
      if (err instanceof HttpErrorResponse && err.status === 403) return 'forbidden';
      this.apiIssue.set(apiErrorMessage(err, 'The API could not confirm your access.'));
      return 'unreachable';
    }
  }

  /** Clears the local session and returns to the login page. */
  async signOut(notice: AuthNotice | null = 'signed-out'): Promise<void> {
    this.notice.set(notice);
    this.clearOwner();
    if (this.client) {
      try {
        await this.client.auth.signOut({ scope: 'local' });
      } catch {
        /* the local session is cleared regardless */
      }
    }
    this.session.set(null);
    await this.router.navigateByUrl('/login');
  }

  /** Called by the HTTP layer on 401 / 403 from an admin endpoint. */
  handleAuthFailure(status: number): void {
    if (this.signingOut) return;
    this.signingOut = true;
    void this.signOut(status === 403 ? 'forbidden' : 'expired').finally(() => (this.signingOut = false));
  }

  private clearOwner(): void {
    this.profile.set(null);
    this.verifiedUserId = null;
  }
}
