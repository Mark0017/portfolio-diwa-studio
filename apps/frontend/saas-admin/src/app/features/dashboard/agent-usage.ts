import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AgentUsage } from '../../shared/models';
import { compactNumber, formatNumber } from '../../shared/utils/format';

/** Conversations per agent as horizontal bars (single series, value at the tip). */
@Component({
  selector: 'app-agent-usage',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (!rows().length) {
      <p class="py-6 text-sm text-ink-2">No agent has had a conversation yet. Test one in the playground to see usage here.</p>
    } @else {
      <ul class="space-y-4">
        @for (row of rows(); track row.agentId) {
          <li>
            <div class="mb-1.5 flex items-baseline justify-between gap-3">
              @if (row.status) {
                <a [routerLink]="['/agents', row.agentId]" class="truncate text-sm font-semibold text-ink hover:text-signal-ink">{{ row.name }}</a>
              } @else {
                <span class="truncate text-sm font-semibold text-ink-3">{{ row.name }}</span>
              }
              <span class="shrink-0 text-xs text-ink-3">{{ row.messages }} messages, {{ row.tokens }} tokens</span>
            </div>
            <div class="flex items-center gap-2" [attr.title]="row.name + ': ' + row.conversationsFull + ' conversations'">
              <div class="h-3 flex-1">
                <div class="bar h-3" [style.width.%]="row.percent"></div>
              </div>
              <span class="num w-12 shrink-0 text-right text-sm font-semibold text-ink">{{ row.conversations }}</span>
            </div>
            <span class="sr-only">{{ row.conversationsFull }} conversations</span>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .bar { min-width: 3px; border-radius: 0 4px 4px 0; background: #2f6fe0; transition: filter 0.15s; }
    .bar:hover { filter: brightness(1.1); }
  `,
})
export class AgentUsageBars {
  readonly data = input.required<AgentUsage[]>();

  protected readonly rows = computed(() => {
    const max = Math.max(1, ...this.data().map((r) => r.conversations));
    return this.data().map((r) => ({
      ...r,
      percent: (r.conversations / max) * 100,
      conversations: compactNumber(r.conversations),
      conversationsFull: formatNumber(r.conversations),
      messages: compactNumber(r.messages),
      tokens: compactNumber(r.tokens),
    }));
  });
}
