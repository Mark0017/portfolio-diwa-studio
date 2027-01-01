import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { AnalyticsOverview, SecurityReport, UsageReport } from '../models';

@Injectable({ providedIn: 'root' })
export class AnalyticsApi {
  private readonly http = inject(HttpClient);

  usage(id: string, days: number, page: number): Observable<UsageReport> {
    return this.http.get<UsageReport>(`${environment.apiUrl}/admin/agents/${id}/usage`, { params: { days, page } });
  }

  security(id: string, days: number): Observable<SecurityReport> {
    return this.http.get<SecurityReport>(`${environment.apiUrl}/admin/agents/${id}/security`, { params: { days } });
  }

  overview(days = 14): Observable<AnalyticsOverview> {
    return this.http.get<AnalyticsOverview>(`${environment.apiUrl}/admin/analytics/overview`, {
      params: { days },
    });
  }
}
