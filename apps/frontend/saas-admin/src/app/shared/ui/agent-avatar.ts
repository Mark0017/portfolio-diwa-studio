import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { contrastInk, initials } from '../utils/format';

@Component({
  selector: 'app-agent-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (url() && !failed()) {
      <img
        [src]="url()"
        alt=""
        class="block size-full rounded-[inherit] object-cover"
        loading="lazy"
        (error)="failed.set(true)"
      />
    } @else {
      <span
        class="grid size-full place-items-center rounded-[inherit] font-display font-semibold"
        [style.background]="bg()"
        [style.color]="ink()"
        aria-hidden="true"
        >{{ letters() }}</span
      >
    }
  `,
  host: {
    class: 'inline-block shrink-0 overflow-hidden',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.border-radius]': 'rounded() ? "999px" : (size() > 48 ? "1rem" : "0.625rem")',
    '[style.font-size.px]': 'size() * 0.38',
  },
})
export class AgentAvatar {
  readonly name = input('');
  readonly url = input<string | null>(null);
  readonly color = input<string | null>(null);
  readonly size = input(36);
  readonly rounded = input(false);

  protected readonly failed = signal(false);
  protected readonly letters = computed(() => initials(this.name()));
  protected readonly bg = computed(() => this.color() || '#2f6fe0');
  protected readonly ink = computed(() => contrastInk(this.bg()));
}
