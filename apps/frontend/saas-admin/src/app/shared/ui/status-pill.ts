import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { AgentStatus } from '../models';
import type { Tone } from '../utils/labels';

@Component({
  selector: 'app-status-pill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="pill" [class]="'pill-' + tone()">
      @if (icon()) {
        <i class="bi" [class]="icon()" aria-hidden="true"></i>
      } @else {
        <span class="pill-dot" aria-hidden="true"></span>
      }
      {{ label() }}
    </span>
  `,
})
export class StatusPill {
  readonly tone = input<Tone>('idle');
  readonly label = input.required<string>();
  readonly icon = input<string | null>(null);
}

@Component({
  selector: 'app-agent-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusPill],
  template: `<app-status-pill [tone]="active() ? 'live' : 'idle'" [label]="active() ? 'Active' : 'Inactive'" />`,
})
export class AgentStatusBadge {
  readonly status = input.required<AgentStatus>();
  protected readonly active = computed(() => this.status() === 'ACTIVE');
}
