import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

/** Adds the owner's Supabase access token to API requests and reacts to auth failures. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(environment.apiUrl)) return next(req);
  const auth = inject(AuthService);
  const isAdmin = req.url.startsWith(`${environment.apiUrl}/admin`);

  return from(auth.accessToken()).pipe(
    switchMap((token) => next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req)),
    catchError((err: unknown) => {
      if (isAdmin && err instanceof HttpErrorResponse && (err.status === 401 || err.status === 403)) {
        auth.handleAuthFailure(err.status);
      }
      return throwError(() => err);
    }),
  );
};
