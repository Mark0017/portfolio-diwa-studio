import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import type { ApiErrorBody, ApiFailure, PublicAgent } from '../shared/models/interface/agent.interface';

/** Public API calls made by the orb iframe (docs/api-contract.md §2). */
@Injectable({ providedIn: 'root' })
export class PublicApi {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl.replace(/\/+$/, '');

  /** Latest public configuration of the session's agent. */
  sessionAgent(token: string): Promise<PublicAgent> {
    return firstValueFrom(
      this.http.get<PublicAgent>(`${this.base}/public/session/agent`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
  }
}

/** Normalises any HTTP failure into `{ status, code, message }`. */
export function toApiFailure(error: unknown): ApiFailure {
  if (error instanceof HttpErrorResponse) {
    const body = (typeof error.error === 'object' && error.error ? error.error : null) as Partial<ApiErrorBody> | null;
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
    return {
      status: error.status,
      code: body?.code ?? null,
      message: message || (error.status === 0 ? 'The API could not be reached.' : `Request failed (${error.status}).`),
    };
  }
  return { status: 0, code: null, message: error instanceof Error ? error.message : 'Unexpected error.' };
}
