import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { toParams } from '../../core/http/params';
import type {
  AgentDetail,
  AgentListQuery,
  AgentModelKey,
  AgentStatus,
  AgentSummary,
  CreateAgent,
  ModelCatalog,
  Paged,
  UpdateAgent,
  UpdateConfig,
  UpdateDeployment,
} from '../models';

@Injectable({ providedIn: 'root' })
export class AgentsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/admin`;

  list(query: AgentListQuery): Observable<Paged<AgentSummary>> {
    return this.http.get<Paged<AgentSummary>>(`${this.base}/agents`, { params: toParams(query) });
  }

  categories(): Observable<string[]> {
    return this.http.get<string[]>(`${this.base}/agents/categories`);
  }

  models(): Observable<ModelCatalog> {
    return this.http.get<ModelCatalog>(`${this.base}/models`);
  }

  get(id: string): Observable<AgentDetail> {
    return this.http.get<AgentDetail>(`${this.base}/agents/${id}`);
  }

  create(body: CreateAgent): Observable<AgentDetail> {
    return this.http.post<AgentDetail>(`${this.base}/agents`, body);
  }

  update(id: string, body: UpdateAgent): Observable<AgentDetail> {
    return this.http.patch<AgentDetail>(`${this.base}/agents/${id}`, body);
  }

  updateConfig(id: string, body: UpdateConfig): Observable<AgentDetail> {
    return this.http.patch<AgentDetail>(`${this.base}/agents/${id}/config`, body);
  }

  setModelKey(id: string, body: AgentModelKey & { apiKey?: string } | { channel: AgentModelKey['channel']; provider: 'default' }): Observable<AgentDetail> {
    return this.http.patch<AgentDetail>(`${this.base}/agents/${id}/model-key`, body);
  }

  updateDeployment(id: string, body: UpdateDeployment): Observable<AgentDetail> {
    return this.http.patch<AgentDetail>(`${this.base}/agents/${id}/deployment`, body);
  }

  setStatus(id: string, status: AgentStatus): Observable<AgentDetail> {
    return this.http.post<AgentDetail>(`${this.base}/agents/${id}/status`, { status });
  }

  duplicate(id: string): Observable<AgentDetail> {
    return this.http.post<AgentDetail>(`${this.base}/agents/${id}/duplicate`, {});
  }

  uploadAvatar(id: string, file: File): Observable<{ avatarUrl: string }> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ avatarUrl: string }>(`${this.base}/agents/${id}/avatar`, form);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/agents/${id}`);
  }
}
