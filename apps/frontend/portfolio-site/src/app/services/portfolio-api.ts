import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  ApiError,
  type ApiErrorBody,
  type ContactRequest,
  type PortfolioAgent,
  type VisitorSession,
} from './api.types';

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Public API client. The agents list is fetched once and shared by the hero assistant
 * and the AI Solutions section.
 */
@Injectable({ providedIn: 'root' })
export class PortfolioApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;
  private inflight: Promise<void> | null = null;

  readonly agentsStatus = signal<LoadStatus>('idle');
  readonly agents = signal<PortfolioAgent[]>([]);
  /** The hero assistant: the featured agent, else the first published one. */
  readonly featuredAgent = computed(() => {
    const list = this.agents();
    return list.find((a) => a.featured) ?? list[0] ?? null;
  });

  /** Loads `GET /public/portfolio/agents` once; pass `force` to retry after an error. */
  loadAgents(force = false): Promise<void> {
    if (this.inflight) return this.inflight;
    if (!force && this.agentsStatus() === 'ready') return Promise.resolve();
    this.agentsStatus.set('loading');
    this.inflight = firstValueFrom(this.http.get<PortfolioAgent[]>(`${this.base}/public/portfolio/agents`))
      .then((list) => {
        this.agents.set(Array.isArray(list) ? list : []);
        this.agentsStatus.set('ready');
      })
      .catch(() => this.agentsStatus.set('error'))
      .finally(() => (this.inflight = null));
    return this.inflight;
  }

  /** `POST /public/agents/:id/session` with the portfolio deployment. */
  async createSession(agentId: string, sessionId: string): Promise<VisitorSession> {
    try {
      return await firstValueFrom(
        this.http.post<VisitorSession>(`${this.base}/public/agents/${encodeURIComponent(agentId)}/session`, {
          deployment: 'portfolio',
          sessionId,
        }),
      );
    } catch (error) {
      throw toApiError(error);
    }
  }

  /** `POST /public/contact`. */
  async sendContact(body: ContactRequest): Promise<void> {
    try {
      await firstValueFrom(this.http.post<{ ok: true }>(`${this.base}/public/contact`, body));
    } catch (error) {
      throw toApiError(error);
    }
  }
}

/** Converts HttpClient / fetch failures into an ApiError with a readable message. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof HttpErrorResponse) {
    const body = (typeof error.error === 'object' && error.error ? error.error : {}) as ApiErrorBody;
    return new ApiError(error.status, body.code, readMessage(body, error.status));
  }
  return new ApiError(0, 'NETWORK', 'Could not reach the server.');
}

export function readMessage(body: ApiErrorBody, status: number): string {
  const raw = Array.isArray(body.message) ? body.message.join(' ') : body.message;
  if (raw && !raw.startsWith('ThrottlerException')) return raw;
  if (status === 0) return 'Could not reach the server.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  return 'Something went wrong. Please try again.';
}
