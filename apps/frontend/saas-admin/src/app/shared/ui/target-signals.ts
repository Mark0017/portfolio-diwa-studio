import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { DeploymentTarget, TargetStatus } from '../models';
import { TARGETS, TARGET_ICONS, TARGET_LABELS, TARGET_STATUS } from '../utils/labels';

/**
 * The deployment signal: one lamp per channel (Portfolio, Chat widget, Voice orb).
 * A lit lamp means visitors can use the agent there right now.
 */
@Component({
  selector: 'app-target-signals',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="flex flex-wrap gap-1.5" [class.flex-col]="layout() === 'stack'" [attr.aria-label]="'Deployment status'">
      @for (item of items(); track item.target) {
        <li
          class="signal tooltip tooltip-top"
          [class.signal-live]="item.tone === 'live'"
          [class.signal-warn]="item.tone === 'warn'"
          [attr.data-tip]="item.explanation"
        >
          <span class="lamp" aria-hidden="true"></span>
          <i class="bi text-[0.8rem]" [class]="item.icon" aria-hidden="true"></i>
          <span>{{ item.label }}</span>
          @if (showStatus()) {
            <span class="signal-status">{{ item.status }}</span>
          }
          <span class="sr-only">: {{ item.explanation }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    .signal {
      display: inline-flex; align-items: center; gap: 0.375rem; height: 1.625rem; padding: 0 0.5rem 0 0.4375rem;
      border-radius: 0.5rem; border: 1px solid var(--color-line); background: #fff; color: var(--color-ink-3);
      font-size: 0.75rem; font-weight: 600; white-space: nowrap;
    }
    .lamp { width: 0.5rem; height: 0.5rem; border-radius: 999px; border: 1.5px solid #b9c1d4; flex: none; }
    .signal-live { color: var(--color-live-ink); border-color: #bfe9da; background: var(--color-live-wash); }
    .signal-live .lamp { border: 0; background: var(--color-live); box-shadow: 0 0 0 3px rgba(182, 240, 106, 0.55); }
    .signal-warn { color: var(--color-amber-ink); border-color: #f3dcb0; background: var(--color-amber-wash); }
    .signal-warn .lamp { border-color: #d89a2b; }
    .signal-status { font-weight: 500; opacity: 0.85; padding-left: 0.375rem; border-left: 1px solid currentColor; margin-left: 0.125rem; }
    .tooltip::before { max-width: 16rem; white-space: normal; font-weight: 500; text-align: left; }
  `,
})
export class TargetSignals {
  readonly targets = input.required<Record<DeploymentTarget, TargetStatus>>();
  readonly showStatus = input(false);
  readonly layout = input<'row' | 'stack'>('row');

  protected readonly items = computed(() =>
    TARGETS.map((target) => {
      const status = this.targets()[target];
      const info = TARGET_STATUS[status];
      return {
        target,
        label: TARGET_LABELS[target],
        icon: TARGET_ICONS[target],
        status: info.label,
        tone: info.tone,
        explanation: info.explanation,
      };
    }),
  );
}
