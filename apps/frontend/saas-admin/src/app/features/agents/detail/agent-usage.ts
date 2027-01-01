import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/http/api-error';
import { AnalyticsApi } from '../../../shared/api/analytics-api';
import type { UsageReport } from '../../../shared/models';
import { CompactNumberPipe, NumberPipe } from '../../../shared/pipes/format.pipes';
import { ErrorState } from '../../../shared/ui/error-state';
import { Pagination } from '../../../shared/ui/pagination';
import { Skeleton } from '../../../shared/ui/skeleton';
import { formatShortDate } from '../../../shared/utils/format';
import { SOURCE_LABELS } from '../../../shared/utils/labels';
import { SourceBreakdown } from '../../dashboard/source-breakdown';
import { AgentDetailState } from './agent-detail.state';
import { dailyCsv, duration, manilaTime, REQUEST_TYPES } from './usage-format';

@Component({
  selector: 'app-agent-usage-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CompactNumberPipe, NumberPipe, ErrorState, Pagination, Skeleton, SourceBreakdown],
  templateUrl: './agent-usage.html',
  styleUrl: './agent-usage.scss',
})
export class AgentUsagePage {
  private readonly api = inject(AnalyticsApi);
  protected readonly detail = inject(AgentDetailState);
  protected readonly days = signal(30);
  private page = 1;
  protected readonly tabStop = signal(0);
  protected readonly focusedDay = signal<number | null>(null);
  protected readonly report = rxResource({
    params: () => {
      const id = this.detail.agent()?.id;
      return id ? { id, days: this.days(), activity: this.detail.activity() } : undefined;
    },
    stream: ({ params }) => this.api.usage(params.id, params.days, this.page),
  });
  protected readonly error = apiErrorMessage;
  protected readonly shortDate = formatShortDate;
  protected readonly time = manilaTime;
  protected readonly duration = duration;
  protected readonly sources = SOURCE_LABELS;
  protected readonly types = REQUEST_TYPES;
  protected readonly ceil = Math.ceil;
  protected readonly metrics = [
    { label: 'AI tokens', key: 'totalTokens' },
    { label: 'Input tokens', key: 'inputTokens' },
    { label: 'Output tokens', key: 'outputTokens' },
    { label: 'AI requests', key: 'requests' },
  ] as const;
  protected readonly view = computed(() => {
    const report = this.report.value();
    if (!report) return null;
    const { daily, hours, month, bySource } = report;
    const charts = [
      { label: 'Conversations per day', key: 'conversations', color: '#5268dc' },
      { label: 'Tokens per day', key: 'totalTokens', color: '#239e95' },
    ] as const;
    return {
      charts: charts.map((chart) => ({ ...chart, max: Math.max(1, ...daily.map((d) => d[chart.key])) })),
      month: new Date(month.name + '-01T12:00:00Z').toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      forecast: Math.round(month.current.totalTokens * month.length / month.day),
      sources: Object.fromEntries(bySource.map((s) => [s.source, s.count])),
      peak: Math.max(...hours),
    };
  });

  protected changeRange(days: number): void {
    if (this.days() === days) return;
    this.page = 1;
    this.tabStop.set(0);
    this.focusedDay.set(null);
    this.days.set(days);
  }

  protected changePage(page: number, history: HTMLElement): void {
    if (this.report.isLoading()) return;
    // A reload keeps the charts and previous page in place while fetching the next rows.
    this.page = page;
    this.report.reload();
    history.scrollIntoView({ block: 'start' });
  }

  protected navigateChart(event: KeyboardEvent, index: number): void {
    const target = event.currentTarget as HTMLButtonElement;
    const buttons = target.parentElement?.children;
    if (!buttons) return;
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: buttons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    (buttons[next] as HTMLButtonElement | undefined)?.focus();
  }

  protected hourLabel(hour: number) {
    return (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM');
  }

  protected download(data: UsageReport): void {
    const agent = this.detail.agent();
    const last = data.daily.at(-1);
    if (!agent || !last) return;
    const url = URL.createObjectURL(new Blob([dailyCsv(data)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${agent.slug}-usage-${data.daily[0].date}-to-${last.date}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
