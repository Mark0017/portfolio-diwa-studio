import { HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';

/** Turns any API failure into one readable sentence for the UI. */
export function apiErrorMessage(err: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return `Can't reach the API at ${environment.apiUrl}. Check that the backend is running.`;
    }
    const body: unknown = err.error;
    if (body && typeof body === 'object' && 'message' in body) {
      const message = (body as { message: unknown }).message;
      if (Array.isArray(message)) return message.join(' ');
      if (typeof message === 'string' && message) return message;
    }
    if (typeof body === 'string' && body.trim() && body.length < 300) return body;
    return `${fallback} (HTTP ${err.status})`;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/** Error code from the API body (`code`), when present. */
export function apiErrorCode(err: unknown): string | null {
  if (err instanceof HttpErrorResponse && err.error && typeof err.error === 'object' && 'code' in err.error) {
    const code = (err.error as { code: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

export function isNotFound(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 404;
}
