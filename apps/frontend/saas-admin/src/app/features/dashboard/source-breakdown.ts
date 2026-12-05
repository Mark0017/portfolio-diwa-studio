import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { ConversationSource } from '../../shared/models';
import { formatNumber } from '../../shared/utils/format';
import { SOURCE_COLORS, SOURCE_LABELS, SOURCE_ORDER } from '../../shared/utils/labels';

/** One whole split into parts: a tall segmented bar plus a legend with counts. */
@Component({
  selector: 'app-source-breakdown',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (total() === 0) {
      <p class="py-6 text-sm text-ink-2">No conversations yet. Once visitors or the playground start chatting, the split by channel appears here.</p>
    } @else {
      <div class="flex h-7 w-full gap-0.5" role="img" [attr.aria-label]="summary()">
        @for (part of parts(); track part.key) {
          @if (part.value > 0) {
            <div
              class="segment"
              [style.flex-grow]="part.value"
              [style.background]="part.color"
              [class.is-hover]="hovered() === part.key"
              (pointerenter)="hovered.set(part.key)"
              (pointerleave)="hovered.set(null)"
              [attr.title]="part.label + ': ' + part.formatted + ' (' + part.share + '%)'"
            >
              @if (part.shareNumber >= 14) {
                <span class="segment-label">{{ part.share }}%</span>
              }
            </div>
          }
        }
      </div>
      <ul class="mt-5 space-y-2.5">
        @for (part of parts(); track part.key) {
          <li class="flex items-center gap-3 text-sm" [class.opacity-60]="hovered() && hovered() !== part.key">
            <span class="size-2.5 shrink-0 rounded-[3px]" [style.background]="part.color" aria-hidden="true"></span>
            <span class="flex-1 text-ink-2">{{ part.label }}</span>
            <span class="num font-semibold text-ink">{{ part.formatted }}</span>
            <span class="num w-12 text-right text-ink-3">{{ part.share }}%</span>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .segment { position: relative; min-width: 4px; border-radius: 4px; display: flex; align-items: center; padding-left: 0.5rem; transition: filter 0.15s; }
    .segment.is-hover { filter: brightness(1.08); }
    .segment-label { font-size: 0.75rem; font-weight: 700; color: #fff; }
  `,
})
export class SourceBreakdown {
  readonly data = input.required<Partial<Record<ConversationSource, number>>>();
  protected readonly hovered = signal<ConversationSource | null>(null);

  protected readonly total = computed(() => SOURCE_ORDER.reduce((sum, key) => sum + (this.data()[key] ?? 0), 0));

  protected readonly parts = computed(() => {
    const total = this.total() || 1;
    return SOURCE_ORDER.map((key) => {
      const value = this.data()[key] ?? 0;
      const shareNumber = (value / total) * 100;
      return {
        key,
        value,
        label: SOURCE_LABELS[key],
        color: SOURCE_COLORS[key],
        formatted: formatNumber(value),
        shareNumber,
        share: shareNumber > 0 && shareNumber < 1 ? '<1' : Math.round(shareNumber).toString(),
      };
    });
  });

  protected readonly summary = computed(
    () => `Conversations by channel: ${this.parts().map((p) => `${p.label} ${p.formatted} (${p.share}%)`).join(', ')}`,
  );
}
