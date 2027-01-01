import { JsonPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  combineLatest,
  distinctUntilChanged,
  finalize,
  map,
  startWith,
  switchMap,
} from 'rxjs';
import { apiErrorMessage, isNotFound } from '../../core/http/api-error';
import { ConfirmService } from '../../core/ui/confirm.service';
import { ToastService } from '../../core/ui/toast.service';
import { ConversationsApi } from '../../shared/api/conversations-api';
import type { ConversationDetail, MessageMetadata } from '../../shared/models';
import { DateTimePipe, NumberPipe } from '../../shared/pipes/format.pipes';
import { AgentAvatar } from '../../shared/ui/agent-avatar';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { PageHeader } from '../../shared/ui/page-header';
import { RichText } from '../../shared/ui/rich-text';
import { Skeleton } from '../../shared/ui/skeleton';
import { StatusPill } from '../../shared/ui/status-pill';
import { SOURCE_LABELS } from '../../shared/utils/labels';

@Component({
  selector: 'app-conversation-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    JsonPipe,
    AgentAvatar,
    DateTimePipe,
    NumberPipe,
    EmptyState,
    ErrorState,
    PageHeader,
    RichText,
    Skeleton,
    StatusPill,
  ],
  templateUrl: './conversation-detail.html',
})
export class ConversationDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ConversationsApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fromAgent = this.route.snapshot.queryParamMap.get('fromAgent');
  protected readonly backLink = this.fromAgent
    ? ['/agents', this.fromAgent, 'conversations']
    : ['/conversations'];
  private readonly retry$ = new Subject<void>();

  protected readonly conversation = signal<ConversationDetail | null>(null);
  protected readonly error = signal<{
    message: string;
    notFound: boolean;
  } | null>(null);
  protected readonly deleting = signal(false);
  protected readonly sourceLabels = SOURCE_LABELS;

  constructor() {
    const id$ = this.route.paramMap.pipe(
      map((params) => params.get('id') ?? ''),
      distinctUntilChanged(),
    );
    combineLatest([id$, this.retry$.pipe(startWith(undefined))])
      .pipe(
        switchMap(([id]) => {
          this.conversation.set(null);
          this.error.set(null);
          return this.api.get(id).pipe(
            catchError((err: unknown) => {
              this.error.set({
                message: apiErrorMessage(
                  err,
                  'Could not load the conversation.',
                ),
                notFound: isNotFound(err),
              });
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((conversation) => this.conversation.set(conversation));
  }

  protected reload(): void {
    this.retry$.next();
  }

  protected hasMetadata(metadata: MessageMetadata | null): boolean {
    return Boolean(metadata && Object.keys(metadata).length);
  }

  protected async remove(id: string): Promise<void> {
    if (this.deleting()) return;
    this.deleting.set(true);
    const confirmed = await this.confirm.confirm({
      title: 'Delete conversation?',
      message:
        'This permanently deletes the transcript. Usage totals are retained.',
      confirmLabel: 'Delete conversation',
      tone: 'danger',
    });
    if (
      this.destroyRef.destroyed ||
      !confirmed ||
      this.conversation()?.id !== id
    ) {
      this.deleting.set(false);
      return;
    }
    this.api
      .remove(id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.deleting.set(false)),
      )
      .subscribe({
        next: () => {
          this.toast.success('Conversation deleted');
          if (this.conversation()?.id === id) {
            void this.router.navigate(this.backLink, {
              queryParamsHandling: 'preserve',
              replaceUrl: true,
            });
          }
        },
        error: (err: unknown) => {
          this.toast.error(
            'Could not delete conversation',
            apiErrorMessage(err),
          );
          if (isNotFound(err) && this.conversation()?.id === id) this.reload();
        },
      });
  }
}
