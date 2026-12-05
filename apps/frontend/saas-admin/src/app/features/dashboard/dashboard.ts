import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { apiErrorMessage } from '../../core/http/api-error';
import { InboxStore } from '../../core/state/inbox.store';
import { AgentsApi } from '../../shared/api/agents-api';
import { AnalyticsApi } from '../../shared/api/analytics-api';
import type { AgentSummary, AnalyticsOverview } from '../../shared/models';
import { CompactNumberPipe, RelativeTimePipe } from '../../shared/pipes/format.pipes';
import { AgentAvatar } from '../../shared/ui/agent-avatar';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { PageHeader } from '../../shared/ui/page-header';
import { AgentStatusBadge } from '../../shared/ui/status-pill';
import { activityIcon, SOURCE_LABELS } from '../../shared/utils/labels';
import { AgentUsageBars } from './agent-usage';
import { DailyChart } from './daily-chart';
import { SourceBreakdown } from './source-breakdown';

@Component({
  selector: 'app-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PageHeader,
    ErrorState,
    EmptyState,
    DailyChart,
    SourceBreakdown,
    AgentUsageBars,
    AgentAvatar,
    AgentStatusBadge,
    CompactNumberPipe,
    RelativeTimePipe,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard {
  private readonly analytics = inject(AnalyticsApi);
  private readonly agentsApi = inject(AgentsApi);
  private readonly inbox = inject(InboxStore);

  protected readonly overview = signal<AnalyticsOverview | null>(null);
  protected readonly recentAgents = signal<AgentSummary[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly sourceLabels = SOURCE_LABELS;

  protected readonly change = computed(() => {
    const o = this.overview();
    if (!o) return null;
    const { last7Days, previous7Days } = o.conversations;
    if (previous7Days === 0) {
      return last7Days === 0
        ? { text: 'No conversations in the last 14 days', direction: 'flat' as const }
        : { text: 'None in the previous 7 days', direction: 'up' as const };
    }
    const pct = Math.round(((last7Days - previous7Days) / previous7Days) * 100);
    const direction = pct > 0 ? ('up' as const) : pct < 0 ? ('down' as const) : ('flat' as const);
    return { text: `${pct > 0 ? '+' : ''}${pct}% vs previous 7 days`, direction };
  });

  protected readonly playgroundAgent = computed(() => this.recentAgents()[0] ?? null);
  protected readonly isEmpty = computed(() => this.overview()?.agents.total === 0);

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      overview: this.analytics.overview(14),
      agents: this.agentsApi.list({ page: 1, pageSize: 5, sort: 'updatedAt' }),
    }).subscribe({
      next: ({ overview, agents }) => {
        this.overview.set(overview);
        this.recentAgents.set(agents.items);
        this.inbox.unread.set(overview.unreadContactMessages);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(apiErrorMessage(err, 'Could not load the dashboard.'));
        this.loading.set(false);
      },
    });
  }

  protected icon(action: string): string {
    return activityIcon(action);
  }
}
