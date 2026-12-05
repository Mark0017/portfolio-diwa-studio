import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, distinctUntilChanged, map, of, switchMap, tap } from 'rxjs';
import { apiErrorMessage } from '../../../core/http/api-error';
import { ModelCatalogStore } from '../../../core/state/model-catalog.store';
import { AgentsApi } from '../../../shared/api/agents-api';
import type { AgentListQuery, AgentSort, AgentStatus, AgentSummary, Paged } from '../../../shared/models';
import { RelativeTimePipe } from '../../../shared/pipes/format.pipes';
import { AgentAvatar } from '../../../shared/ui/agent-avatar';
import { EmptyState } from '../../../shared/ui/empty-state';
import { ErrorState } from '../../../shared/ui/error-state';
import { PageHeader } from '../../../shared/ui/page-header';
import { Pagination } from '../../../shared/ui/pagination';
import { Skeleton } from '../../../shared/ui/skeleton';
import { AgentStatusBadge } from '../../../shared/ui/status-pill';
import { TargetSignals } from '../../../shared/ui/target-signals';
import { AgentActions } from '../shared/agent-actions.service';

const PAGE_SIZE = 20;

@Component({
  selector: 'app-agent-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PageHeader,
    EmptyState,
    ErrorState,
    Skeleton,
    Pagination,
    AgentAvatar,
    AgentStatusBadge,
    TargetSignals,
    RelativeTimePipe,
  ],
  templateUrl: './agent-list.html',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'openMenu.set(null)',
    '(window:resize)': 'openMenu.set(null)',
    '(window:scroll)': 'openMenu.set(null)',
  },
})
export class AgentList {
  private readonly api = inject(AgentsApi);
  private readonly actions = inject(AgentActions);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly catalog = inject(ModelCatalogStore);

  protected readonly query = signal<AgentListQuery>(this.readQuery());
  protected readonly searchText = signal(this.query().search ?? '');
  protected readonly categories = signal<string[]>([]);
  protected readonly result = signal<Paged<AgentSummary> | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly openMenu = signal<string | null>(null);
  protected readonly menuPos = signal({ top: 0, left: 0 });
  private readonly search$ = new Subject<string>();

  protected readonly hasFilters = computed(() => {
    const q = this.query();
    return !!(q.search || q.status || q.category);
  });

  protected readonly sortOptions: { value: AgentSort; label: string }[] = [
    { value: 'updatedAt', label: 'Recently updated' },
    { value: 'createdAt', label: 'Newest first' },
    { value: 'name', label: 'Name, A to Z' },
  ];

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.catalog.ensure();
    this.api.categories().pipe(takeUntilDestroyed()).subscribe({ next: (c) => this.categories.set(c), error: () => undefined });

    this.search$
      .pipe(map((v) => v.trim()), debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((search) => this.patch({ search, page: 1 }));

    const query$ = toObservable(this.query);
    query$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((q) =>
          this.api.list({ ...q, pageSize: PAGE_SIZE }).pipe(
            map((data) => ({ data, error: null as string | null })),
            catchError((err: unknown) => of({ data: null, error: apiErrorMessage(err, 'Could not load agents.') })),
          ),
        ),
        takeUntilDestroyed(destroyRef),
      )
      .subscribe(({ data, error }) => {
        this.loading.set(false);
        if (error) this.error.set(error);
        else this.result.set(data);
      });
  }

  private readQuery(): AgentListQuery {
    const p = this.route.snapshot.queryParamMap;
    const status = p.get('status');
    const sort = p.get('sort');
    return {
      search: p.get('search') ?? '',
      status: status === 'ACTIVE' || status === 'INACTIVE' ? status : '',
      category: p.get('category') ?? '',
      sort: sort === 'createdAt' || sort === 'name' ? sort : 'updatedAt',
      page: Math.max(1, Number(p.get('page')) || 1),
    };
  }

  protected patch(change: Partial<AgentListQuery>): void {
    const next = { ...this.query(), ...change };
    this.query.set(next);
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl: true,
      queryParams: {
        search: next.search || null,
        status: next.status || null,
        category: next.category || null,
        sort: next.sort === 'updatedAt' ? null : next.sort,
        page: next.page && next.page > 1 ? next.page : null,
      },
    });
  }

  protected onSearch(value: string): void {
    this.searchText.set(value);
    this.search$.next(value);
  }

  protected clearFilters(): void {
    this.searchText.set('');
    this.patch({ search: '', status: '', category: '', page: 1 });
  }

  protected reload(): void {
    this.query.set({ ...this.query() });
  }

  protected modelLabel(id: string | null): string {
    if (!id) return 'Default model';
    return this.catalog.textModel(id)?.label ?? id;
  }

  protected toggleMenu(event: Event, id: string): void {
    event.stopPropagation();
    if (this.openMenu() === id) {
      this.openMenu.set(null);
      return;
    }
    // Fixed positioning so the menu is never clipped by the table's scroll container.
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const height = 184;
    const top = rect.bottom + height + 8 > window.innerHeight ? rect.top - height - 4 : rect.bottom + 4;
    this.menuPos.set({ top, left: Math.max(8, rect.right - 208) });
    this.openMenu.set(id);
  }

  protected onDocumentClick(event: Event): void {
    if (this.openMenu() && !(event.target as HTMLElement | null)?.closest('[data-row-menu]')) this.openMenu.set(null);
  }

  protected async toggleStatus(agent: AgentSummary): Promise<void> {
    this.openMenu.set(null);
    this.busyId.set(agent.id);
    const next: AgentStatus = agent.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const updated = await this.actions.setStatus(agent, next);
    this.busyId.set(null);
    if (updated) this.reload();
  }

  protected async duplicate(agent: AgentSummary): Promise<void> {
    this.openMenu.set(null);
    this.busyId.set(agent.id);
    await this.actions.duplicate(agent);
    this.busyId.set(null);
  }

  protected async remove(agent: AgentSummary): Promise<void> {
    this.openMenu.set(null);
    if (await this.actions.remove(agent)) {
      const r = this.result();
      // Step back a page when the last row of a page was deleted.
      if (r && r.items.length === 1 && (this.query().page ?? 1) > 1) this.patch({ page: (this.query().page ?? 1) - 1 });
      else this.reload();
    }
  }
}
