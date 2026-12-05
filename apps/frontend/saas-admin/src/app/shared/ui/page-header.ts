import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <header class="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div class="min-w-0">
        @if (backLink()) {
          <a
            [routerLink]="backLink()"
            class="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink"
          >
            <i class="bi bi-arrow-left" aria-hidden="true"></i>{{ backLabel() }}
          </a>
        }
        <h1 class="text-[1.75rem] font-semibold">{{ title() }}</h1>
        @if (description()) {
          <p class="mt-1 max-w-[68ch] text-ink-2">{{ description() }}</p>
        }
        <ng-content select="[meta]" />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <ng-content />
      </div>
    </header>
  `,
})
export class PageHeader {
  readonly title = input.required<string>();
  readonly description = input<string | null>(null);
  readonly backLink = input<string | null>(null);
  readonly backLabel = input('Back');
}
