import { HttpClient, HttpErrorResponse, HttpXhrBackend, type HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, from, switchMap, throwError, type Observable } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Multipart uploads with real progress events. The app's HttpClient uses fetch, which
 * cannot report upload progress, so uploads go through XHR with the same auth handling.
 */
@Injectable({ providedIn: 'root' })
export class UploadClient {
  private readonly auth = inject(AuthService);
  private readonly http = new HttpClient(inject(HttpXhrBackend));

  post<T>(url: string, body: FormData): Observable<HttpEvent<T>> {
    return from(this.auth.accessToken()).pipe(
      switchMap((token) =>
        this.http.post<T>(url, body, {
          reportProgress: true,
          observe: 'events',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }),
      ),
      catchError((err: unknown) => {
        if (err instanceof HttpErrorResponse && (err.status === 401 || err.status === 403)) {
          this.auth.handleAuthFailure(err.status);
        }
        return throwError(() => err);
      }),
    );
  }
}
