import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, type Observable } from 'rxjs';
import { apiErrorMessage, isNotFound } from '../../core/http/api-error';
import { InboxStore } from '../../core/state/inbox.store';
import { ConfirmService } from '../../core/ui/confirm.service';
import { ToastService } from '../../core/ui/toast.service';
import { ContactApi } from '../../shared/api/contact-api';
import type { ContactMessage, ContactPage } from '../../shared/models';
import {
  DateTimePipe,
  NumberPipe,
  RelativeTimePipe,
} from '../../shared/pipes/format.pipes';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { PageHeader } from '../../shared/ui/page-header';
import { Pagination } from '../../shared/ui/pagination';
import { Skeleton } from '../../shared/ui/skeleton';
import { StatusPill } from '../../shared/ui/status-pill';

@Component({
  selector: 'app-inbox',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DateTimePipe,
    EmptyState,
    ErrorState,
    NumberPipe,
    PageHeader,
    Pagination,
    RelativeTimePipe,
    Skeleton,
    StatusPill,
  ],
  templateUrl: './inbox.html',
})
export class Inbox {
  private readonly api = inject(ContactApi);
  private readonly inbox = inject(InboxStore);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly listTitle =
    viewChild<ElementRef<HTMLHeadingElement>>('listTitle');
  private readonly messageTitle =
    viewChild<ElementRef<HTMLHeadingElement>>('messageTitle');
  private requestedPage = 1;

  protected readonly result = signal<ContactPage | null>(null);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly selectedId = signal<string | null>(null);
  protected readonly selected = computed(
    () =>
      this.result()?.items.find(
        (message) => message.id === this.selectedId(),
      ) ?? null,
  );

  constructor() {
    this.load();
  }

  protected load(page = this.requestedPage): void {
    if (this.loading()) return;
    if (page !== this.requestedPage) this.selectedId.set(null);
    this.requestedPage = page;
    this.loading.set(true);
    this.error.set(null);
    this.api
      .list(page)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.loading.set(false);
          if (data.page > data.totalPages) {
            this.load(data.totalPages);
            return;
          }
          this.result.set(data);
          this.inbox.unread.set(data.unread);
          if (!this.selected()) this.selectedId.set(null);
        },
        error: (err: unknown) => {
          this.error.set(
            apiErrorMessage(err, 'Could not load contact messages.'),
          );
          this.loading.set(false);
        },
      });
  }

  protected replyLink(email: string): string {
    const separator = email.lastIndexOf('@');
    const mailbox = encodeURIComponent(email.slice(0, separator));
    const domain = encodeURIComponent(email.slice(separator + 1));
    return 'mailto:' + mailbox + '@' + domain;
  }

  protected open(id: string): void {
    this.selectedId.set(id);
    afterNextRender(() => this.messageTitle()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected close(): void {
    this.selectedId.set(null);
    afterNextRender(() => this.listTitle()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  protected mark(message: ContactMessage): void {
    if (this.busy() || this.loading()) return;
    const read = !message.readAt;
    this.busy.set(true);
    this.write(
      this.api.mark(message.id, read),
      read ? 'Marked as read' : 'Marked as unread',
      'Could not update message',
    );
  }

  protected async remove(message: ContactMessage): Promise<void> {
    if (this.busy() || this.loading()) return;
    this.busy.set(true);
    const confirmed = await this.confirm.confirm({
      title: 'Delete contact message?',
      message:
        'The message from ' +
        message.name +
        ' will be permanently removed from your inbox.',
      confirmLabel: 'Delete message',
      tone: 'danger',
    });
    if (this.destroyRef.destroyed || !confirmed) {
      this.busy.set(false);
      return;
    }
    this.write(
      this.api.remove(message.id),
      'Message deleted',
      'Could not delete message',
    );
  }

  private write(
    request: Observable<unknown>,
    success: string,
    failure: string,
  ): void {
    request
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.toast.success(success);
          this.load();
        },
        error: (err: unknown) => {
          this.toast.error(failure, apiErrorMessage(err));
          if (isNotFound(err)) this.load();
        },
      });
  }
}
