import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ConnectionState } from '../../models/interface/chat.interface';

const LABELS: Record<ConnectionState, string> = {
  online: 'Online',
  connecting: 'Reconnecting',
  offline: 'Offline',
};

/** Connection dot shown on the agent avatar. The label is exposed to assistive tech. */
@Component({
  selector: 'app-status-indicator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  template: `<span class="diwa-status" [attr.data-state]="state()" role="img" [attr.aria-label]="label()" [title]="label()"></span>`,
  styles: `
    .diwa-status {
      display: block;
      width: 11px;
      height: 11px;
      border-radius: 999px;
      box-shadow: 0 0 0 2px var(--diwa-primary);
      background: #b6f06a;
    }
    .diwa-status[data-state='connecting'] {
      background: #f5c451;
      animation: diwa-status-pulse 1.2s ease-in-out infinite;
    }
    .diwa-status[data-state='offline'] {
      background: #a3adbb;
    }
    @keyframes diwa-status-pulse {
      50% {
        opacity: 0.45;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .diwa-status {
        animation: none !important;
      }
    }
  `,
})
export class StatusIndicator {
  readonly state = input<ConnectionState>('online');
  protected readonly label = computed(() => LABELS[this.state()]);
}
