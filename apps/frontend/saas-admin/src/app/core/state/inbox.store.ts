import { Injectable, inject, signal } from '@angular/core';
import { ContactApi } from '../../shared/api/contact-api';

/** Unread contact message count for the sidebar badge. */
@Injectable({ providedIn: 'root' })
export class InboxStore {
  private readonly api = inject(ContactApi);
  readonly unread = signal(0);

  refresh(): void {
    this.api.list(1, 1).subscribe({
      next: (page) => this.unread.set(page.unread),
      error: () => undefined,
    });
  }
}
