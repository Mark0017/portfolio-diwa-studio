import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { HealthReport } from '../models';

@Injectable({ providedIn: 'root' })
export class SystemApi {
  private readonly http = inject(HttpClient);

  /** Public health endpoint: which integrations are configured on the server. */
  health(): Observable<HealthReport> {
    return this.http.get<HealthReport>(`${environment.apiUrl}/health`);
  }
}
