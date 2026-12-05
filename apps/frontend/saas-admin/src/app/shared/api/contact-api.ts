import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { ContactPage } from '../models';

@Injectable({ providedIn: 'root' })
export class ContactApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/admin/contact-messages`;

  list(page = 1, pageSize = 20): Observable<ContactPage> {
    return this.http.get<ContactPage>(this.base, { params: { page, pageSize } });
  }

  mark(id: string, read: boolean): Observable<{ ok: true }> {
    return this.http.patch<{ ok: true }>(`${this.base}/${id}`, { read });
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
