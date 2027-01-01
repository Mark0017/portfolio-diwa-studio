import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  ActivatedRoute,
  Router,
  RouterLink,
  type ParamMap,
} from '@angular/router';
import {
  EMPTY,
  of,
  Subject,
  catchError,
  combineLatest,
  expand,
  map,
  reduce,
  startWith,
  switchMap,
} from 'rxjs';
import { AgentDetailState } from '../agents/detail/agent-detail.state';
import { apiErrorMessage } from '../../core/http/api-error';
import { AgentsApi } from '../../shared/api/agents-api';
import { ConversationsApi } from '../../shared/api/conversations-api';
import type {
  AgentSummary,
  ConversationListItem,
  ConversationQuery,
  Paged,
} from '../../shared/models';
import {
  DateTimePipe,
  NumberPipe,
  RelativeTimePipe,
} from '../../shared/pipes/format.pipes';
import { AgentAvatar } from '../../shared/ui/agent-avatar';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { PageHeader } from '../../shared/ui/page-header';
import { Pagination } from '../../shared/ui/pagination';
import { Skeleton } from '../../shared/ui/skeleton';
import { SOURCE_LABELS, SOURCE_ORDER } from '../../shared/utils/labels';

const PAGE_SIZE = 20;
type Filters = Required<Omit<ConversationQuery, 'pageSize'>>;
type AgentOption = Pick<AgentSummary, 'id' | 'name'>;

@Component({
  selector: 'app-conversation-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    FormsModule,
    PageHeader,
    AgentAvatar,
    EmptyState,
    ErrorState,
    Pagination,
    Skeleton,
    DateTimePipe,
    NumberPipe,
    RelativeTimePipe,
  ],
  templateUrl: './conversation-list.html',
})
export class ConversationList {
  private readonly api = inject(ConversationsApi);
  private readonly agentsApi = inject(AgentsApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly retry$ = new Subject<void>();
  private readonly detail = inject(AgentDetailState, { optional: true });
  protected readonly scopedId = this.detail?.agent()?.id;
  private readonly filters$ = this.route.queryParamMap.pipe(map((params) => {
    const filters = readFilters(params);
    return this.scopedId ? { ...filters, agentId: this.scopedId } : filters;
  }));

  protected readonly filters = toSignal(this.filters$, {
    initialValue: readFilters(this.route.snapshot.queryParamMap),
  });
  protected readonly result = signal<Paged<ConversationListItem> | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly agents = signal<AgentOption[]>([]);
  protected readonly agentsLoading = signal(true);
  protected readonly agentsError = signal(false);
  protected readonly sources = SOURCE_ORDER;
  protected readonly sourceLabels = SOURCE_LABELS;

  protected readonly hasFilters = computed(() => {
    const { agentId, source, channel } = this.filters();
    return Boolean((!this.scopedId && agentId) || source || channel);
  });
  protected readonly missingAgent = computed(() => {
    const { agentId } = this.filters();
    return agentId && !this.agents().some((agent) => agent.id === agentId);
  });

  constructor() {
    if (!this.scopedId) this.loadAgents();
    else this.agentsLoading.set(false);
    const activity = this.detail ? toObservable(this.detail.activity) : of(0);
    combineLatest([this.filters$, this.retry$.pipe(startWith(undefined)), activity])
      .pipe(
        switchMap(([filters]) => {
          this.loading.set(true);
          this.error.set(null);
          return this.api.list({ ...filters, pageSize: PAGE_SIZE }).pipe(
            catchError((err: unknown) => {
              this.error.set(
                apiErrorMessage(err, 'Could not load conversations.'),
              );
              this.loading.set(false);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((data) => {
        if (data.page > data.totalPages) {
          this.navigate({ page: data.totalPages }, true);
          return;
        }
        this.result.set(data);
        this.loading.set(false);
      });
  }

  protected loadAgents(): void {
    this.agentsLoading.set(true);
    this.agentsError.set(false);
    const query = { pageSize: 100, sort: 'name' } as const;
    this.agentsApi
      .list({ ...query, page: 1 })
      .pipe(
        expand((data) =>
          data.page < data.totalPages
            ? this.agentsApi.list({ ...query, page: data.page + 1 })
            : EMPTY,
        ),
        reduce(
          (agents, data) => agents.concat(data.items),
          [] as AgentOption[],
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (agents) => {
          this.agents.set(agents);
          this.agentsLoading.set(false);
        },
        error: () => {
          this.agentsError.set(true);
          this.agentsLoading.set(false);
        },
      });
  }

  protected reload(): void {
    this.retry$.next();
  }

  protected filter(change: Partial<Omit<Filters, 'page'>>): void {
    this.navigate({ ...change, page: 1 }, true);
  }

  protected filterSource(value: string): void {
    this.filter({ source: readSource(value) });
  }

  protected filterChannel(value: string): void {
    this.filter({ channel: readChannel(value) });
  }

  protected navigate(change: Partial<Filters>, replaceUrl = false): void {
    const { agentId, source, channel, page } = { ...this.filters(), ...change };
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl,
      queryParams: {
        agentId: this.scopedId ? null : agentId || null,
        source: source || null,
        channel: channel || null,
        page: page > 1 ? page : null,
      },
    });
  }
}

function readFilters(params: ParamMap): Filters {
  const page = Number(params.get('page'));
  return {
    agentId: params.get('agentId') ?? '',
    source: readSource(params.get('source')),
    channel: readChannel(params.get('channel')),
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

function readSource(source: string | null): Filters['source'] {
  return SOURCE_ORDER.find((value) => value === source) ?? '';
}

function readChannel(channel: string | null): Filters['channel'] {
  return channel === 'TEXT' || channel === 'VOICE' ? channel : '';
}
