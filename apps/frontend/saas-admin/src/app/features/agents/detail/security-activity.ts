import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { apiErrorMessage } from '../../../core/http/api-error';
import { AnalyticsApi } from '../../../shared/api/analytics-api';
import { NumberPipe } from '../../../shared/pipes/format.pipes';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { SOURCE_LABELS } from '../../../shared/utils/labels';
import { AgentDetailState } from './agent-detail.state';
import { duration, manilaTime, REQUEST_TYPES } from './usage-format';

@Component({
  selector: 'app-security-activity',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NumberPipe, ErrorState, Skeleton],
  template: `
    <section class="panel mb-4 space-y-4 p-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="section-title">Security</h2>
          <p class="mt-1 text-sm text-ink-2">Review public activity and control where this agent can answer.</p>
        </div>
        <div class="inline-flex gap-1 rounded-xl bg-mist p-1" role="group" aria-label="Activity period">
          @for (range of [1, 7, 30]; track range) {
            <button class="btn btn-sm border-0" [class]="days() === range ? 'bg-white text-signal-ink shadow-sm' : 'btn-ghost text-ink-2'"
              [attr.aria-pressed]="days() === range" (click)="days.set(range)">{{ range === 1 ? '24 hours' : range + ' days' }}</button>
          }
        </div>
      </div>
      @if (report.error(); as issue) {
        <app-error-state title="Could not load activity" [message]="error(issue)" (retry)="report.reload()" />
      } @else if (report.value(); as data) {
        <dl class="grid gap-3 @min-[30rem]:grid-cols-3">
          @for (metric of [['Chat requests', data.chat], ['Voice calls', data.voice], ['Failed requests', data.failed]]; track metric[0]) {
            <div class="rounded-xl border border-line p-4">
              <dt class="text-sm text-ink-2">{{ metric[0] }}</dt>
              <dd class="num mt-1 text-xl font-semibold">{{ count(metric[1]) | num }}</dd>
            </div>
          }
        </dl>
        <h3 class="text-sm font-semibold">Recent public requests · Manila time</h3>
        @if (data.recent.length) {
          <div class="scroll-thin max-h-80 overflow-auto rounded-lg border border-line">
            <table class="data-table">
              <thead><tr><th>When</th><th>Result</th><th>Type</th><th>Website</th><th>Device</th></tr></thead>
              <tbody>
                @for (row of data.recent; track row.id) {
                  <tr>
                    <td class="whitespace-nowrap">{{ time(row.createdAt) }}</td>
                    <td><span class="pill" [class]="row.success ? 'pill-live' : 'pill-danger'">{{ row.success ? 'Done' : 'Failed' }}</span>
                      @if (row.errorCode) { <span class="block text-xs text-danger-ink">{{ row.errorCode }}</span> }
                    </td>
                    <td>{{ types[row.type] }}</td>
                    <td class="break-all">{{ row.origin || (row.source ? sources[row.source] : '—') }}</td>
                    <td>{{ row.device || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else { <p class="text-sm text-ink-2">No public requests recorded in this period.</p> }
        <p class="rounded-lg bg-mist p-3 text-xs text-ink-2">Server limits apply even if the agent allows more.
          Each public chat is capped at {{ data.maxMessages | num }} messages and each call at {{ duration(data.maxVoiceSeconds * 1000) }}.</p>
      } @else { <app-skeleton [rows]="3" /> }
    </section>
  `,
})
export class SecurityActivity {
  private readonly api = inject(AnalyticsApi);
  private readonly detail = inject(AgentDetailState);
  protected readonly days = signal(7);
  protected readonly types = REQUEST_TYPES;
  protected readonly sources = SOURCE_LABELS;
  protected readonly time = manilaTime;
  protected readonly duration = duration;
  protected readonly count = Number;
  protected readonly error = apiErrorMessage;
  protected readonly report = rxResource({
    params: () => {
      const id = this.detail.agent()?.id;
      return id ? { id, days: this.days() } : undefined;
    },
    stream: ({ params }) => this.api.security(params.id, params.days),
  });
}
