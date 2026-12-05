import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col items-center px-6 py-12 text-center" [class.py-8]="compact()">
      <span class="mb-4 grid size-12 place-items-center rounded-2xl bg-signal-wash text-xl text-signal-ink" aria-hidden="true">
        <i class="bi" [class]="icon()"></i>
      </span>
      <p class="font-display text-lg font-semibold text-ink">{{ title() }}</p>
      @if (message()) {
        <p class="mt-1 max-w-[52ch] text-sm text-ink-2">{{ message() }}</p>
      }
      <div class="mt-5 flex flex-wrap justify-center gap-2 empty:hidden"><ng-content /></div>
    </div>
  `,
})
export class EmptyState {
  readonly icon = input('bi-inbox');
  readonly title = input.required<string>();
  readonly message = input<string | null>(null);
  readonly compact = input(false);
}
