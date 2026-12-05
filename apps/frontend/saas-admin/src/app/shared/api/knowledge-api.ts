import { HttpClient, type HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { UploadClient } from './upload-client';
import type { FaqItem, KnowledgeSearchResult, KnowledgeSource, UpdateKnowledgeSource } from '../models';

@Injectable({ providedIn: 'root' })
export class KnowledgeApi {
  private readonly http = inject(HttpClient);
  private readonly uploads = inject(UploadClient);

  private base(agentId: string): string {
    return `${environment.apiUrl}/admin/agents/${agentId}/knowledge`;
  }

  list(agentId: string): Observable<KnowledgeSource[]> {
    return this.http.get<KnowledgeSource[]>(this.base(agentId));
  }

  get(agentId: string, sourceId: string): Observable<KnowledgeSource> {
    return this.http.get<KnowledgeSource>(`${this.base(agentId)}/${sourceId}`);
  }

  createText(agentId: string, name: string, content: string): Observable<KnowledgeSource> {
    return this.http.post<KnowledgeSource>(`${this.base(agentId)}/text`, { name, content });
  }

  createFaq(agentId: string, name: string, items: FaqItem[]): Observable<KnowledgeSource> {
    return this.http.post<KnowledgeSource>(`${this.base(agentId)}/faq`, { name, items });
  }

  createUrl(agentId: string, url: string, name?: string): Observable<KnowledgeSource> {
    return this.http.post<KnowledgeSource>(`${this.base(agentId)}/url`, name ? { url, name } : { url });
  }

  /** Multipart upload with progress events. */
  uploadFile(agentId: string, file: File, name?: string): Observable<HttpEvent<KnowledgeSource>> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (name) form.append('name', name);
    return this.uploads.post<KnowledgeSource>(`${this.base(agentId)}/file`, form);
  }

  update(agentId: string, sourceId: string, body: UpdateKnowledgeSource): Observable<KnowledgeSource> {
    return this.http.patch<KnowledgeSource>(`${this.base(agentId)}/${sourceId}`, body);
  }

  reprocess(agentId: string, sourceId: string): Observable<KnowledgeSource> {
    return this.http.post<KnowledgeSource>(`${this.base(agentId)}/${sourceId}/reprocess`, {});
  }

  remove(agentId: string, sourceId: string): Observable<void> {
    return this.http.delete<void>(`${this.base(agentId)}/${sourceId}`);
  }

  search(agentId: string, query: string): Observable<KnowledgeSearchResult> {
    return this.http.post<KnowledgeSearchResult>(`${this.base(agentId)}/search`, { query });
  }
}
