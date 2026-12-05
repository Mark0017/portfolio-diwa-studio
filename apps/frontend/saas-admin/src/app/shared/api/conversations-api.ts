import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { toParams } from '../../core/http/params';
import type { ConversationDetail, ConversationListItem, ConversationQuery, Paged } from '../models';

@Injectable({ providedIn: 'root' })
export class ConversationsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/admin/conversations`;

  list(query: ConversationQuery): Observable<Paged<ConversationListItem>> {
    return this.http.get<Paged<ConversationListItem>>(this.base, { params: toParams(query) });
  }

  get(id: string): Observable<ConversationDetail> {
    return this.http.get<ConversationDetail>(`${this.base}/${id}`);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
