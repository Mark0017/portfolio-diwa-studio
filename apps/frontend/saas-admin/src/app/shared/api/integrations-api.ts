import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { GoogleAccess, GoogleCalendar, GoogleStatus, Integration, IntegrationDraft, IntegrationProvider, IntegrationTest } from '../models';

type Settings = IntegrationDraft['settings'];

@Injectable({ providedIn: 'root' })
export class IntegrationsApi {
  private readonly http = inject(HttpClient);
  private readonly providersUrl = `${environment.apiUrl}/admin/integration-providers`;

  private readonly googleUrl = `${environment.apiUrl}/admin/google`;

  private base(agentId: string): string {
    return `${environment.apiUrl}/admin/agents/${agentId}/integrations`;
  }

  providers(): Observable<IntegrationProvider[]> {
    return this.http.get<IntegrationProvider[]>(this.providersUrl);
  }

  /** Fails when the settings are incomplete or malformed. Contacts nobody. */
  check(provider: string, settings: Settings): Observable<void> {
    return this.http.post<void>(`${this.providersUrl}/${provider}/check`, { settings });
  }

  /** Tries a connection that is not saved. */
  test(provider: string, settings: Settings): Observable<IntegrationTest> {
    return this.http.post<IntegrationTest>(`${this.providersUrl}/${provider}/test`, { settings });
  }

  list(agentId: string): Observable<Integration[]> {
    return this.http.get<Integration[]>(this.base(agentId));
  }

  create(agentId: string, body: IntegrationDraft): Observable<Integration> {
    return this.http.post<Integration>(this.base(agentId), body);
  }

  update(agentId: string, id: string, body: Partial<Omit<IntegrationDraft, 'provider'>>): Observable<Integration> {
    return this.http.patch<Integration>(`${this.base(agentId)}/${id}`, body);
  }

  /** Tries a saved connection with the changes in `settings`. */
  testSaved(agentId: string, id: string, settings: Settings): Observable<IntegrationTest> {
    return this.http.post<IntegrationTest>(`${this.base(agentId)}/${id}/test`, { settings });
  }

  remove(agentId: string, id: string): Observable<void> {
    return this.http.delete<void>(`${this.base(agentId)}/${id}`);
  }

  google(): Observable<GoogleStatus> {
    return this.http.get<GoogleStatus>(this.googleUrl);
  }

  /** The Google page to send the owner to. It returns to this agent's Integrations tab. */
  connectGoogle(agentId: string, access: GoogleAccess): Observable<{ url: string }> {
    return this.http.post<{ url: string }>(`${this.googleUrl}/connect`, { agentId, access });
  }

  googleCalendars(): Observable<GoogleCalendar[]> {
    return this.http.get<GoogleCalendar[]>(`${this.googleUrl}/calendars`);
  }

  /** `revoked` is false when Google could not be told; access then has to be removed there by hand. */
  disconnectGoogle(): Observable<{ revoked: boolean }> {
    return this.http.delete<{ revoked: boolean }>(this.googleUrl);
  }
}
