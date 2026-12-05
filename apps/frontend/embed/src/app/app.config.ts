import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    // Angular 22 uses the fetch backend by default (`withFetch()` is deprecated and a no-op).
    // Chat streaming itself calls fetch directly to read the SSE body.
    provideHttpClient(),
    provideRouter(appRoutes),
  ],
};
