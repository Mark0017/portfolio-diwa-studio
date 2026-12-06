import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { PublicAgent } from '../../shared/models/interface/agent.interface';
import type { ChatStreamEvent } from '../../shared/models/interface/chat.interface';
import { LAUNCH_PARAMS } from '../../shared/utils/launch-params';
import { tokenExpiry } from '../../shared/utils/voice-chat';
import { HostBridge } from '../host-bridge/host-bridge';
import { ApiError } from './api-error';
import { readSse } from './sse-reader';

const STREAM_EVENTS = ['start', 'delta', 'error', 'done'];

/**
 * Public API client for the widget. Holds the visitor session token and renews it once
 * through the host page when the API reports SESSION_EXPIRED / SESSION_REQUIRED.
 */
@Injectable({ providedIn: 'root' })
export class WidgetApi {
  private readonly http = inject(HttpClient);
  private readonly bridge = inject(HostBridge);
  private readonly baseUrl = environment.apiUrl.replace(/\/+$/, '');
  private token: string | null = LAUNCH_PARAMS.token;

  /** True while a new session token is being requested from the host page. */
  readonly renewing = signal(false);

  get hasToken(): boolean {
    return !!this.token;
  }

  /** Gets a token from the host page (used when the iframe was opened without one). */
  async renewToken(): Promise<void> {
    this.renewing.set(true);
    try {
      const issued = await this.bridge.requestToken();
      this.token = issued.token;
    } finally {
      this.renewing.set(false);
    }
  }

  /** Session token for the voice socket, renewed first when missing or expiring within a minute. */
  async voiceToken(): Promise<string> {
    const expires = this.token ? tokenExpiry(this.token) : null;
    if (!this.token || (expires !== null && expires - Date.now() < 60_000)) await this.renewToken();
    if (!this.token) throw ApiError.network();
    return this.token;
  }

  /** `GET /public/session/agent` — the agent's latest public configuration. */
  loadAgent(): Promise<PublicAgent> {
    return this.authorized(async (token) => {
      try {
        return await firstValueFrom(
          this.http.get<PublicAgent>(`${this.baseUrl}/public/session/agent`, {
            headers: { Authorization: `Bearer ${token}` },
          }),
        );
      } catch (error) {
        if (error instanceof HttpErrorResponse) {
          throw error.status === 0 ? ApiError.network() : ApiError.fromBody(error.status, error.error);
        }
        throw error;
      }
    });
  }

  /** `POST /public/chat/stream` — yields start / delta / error / done events. */
  async *chat(message: string, conversationId: string | null, signal: AbortSignal): AsyncGenerator<ChatStreamEvent> {
    const response = await this.authorized((token) => this.openStream(token, message, conversationId, signal));
    if (!response.body) throw ApiError.network();

    for await (const { event, data } of readSse(response.body)) {
      if (!STREAM_EVENTS.includes(event)) continue; // ping and unknown events
      try {
        const payload = JSON.parse(data) as Record<string, unknown>;
        yield { ...payload, type: event } as ChatStreamEvent;
      } catch {
        // Ignore a malformed block rather than failing the whole reply.
      }
    }
  }

  private async openStream(
    token: string,
    message: string,
    conversationId: string | null,
    signal: AbortSignal,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/public/chat/stream`, {
        method: 'POST',
        headers: {
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(conversationId ? { message, conversationId } : { message }),
        signal,
        cache: 'no-store',
        credentials: 'omit',
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw ApiError.network();
    }

    const type = response.headers.get('content-type') ?? '';
    if (response.ok && type.includes('text/event-stream')) return response;

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    throw ApiError.fromBody(response.status, body);
  }

  /** Runs `request` with the current token; on a session error renews it once and retries. */
  private async authorized<T>(request: (token: string) => Promise<T>): Promise<T> {
    if (!this.token) await this.renewToken();
    try {
      return await request(this.token as string);
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind !== 'session') throw error;
      await this.renewToken();
      return request(this.token as string);
    }
  }
}
