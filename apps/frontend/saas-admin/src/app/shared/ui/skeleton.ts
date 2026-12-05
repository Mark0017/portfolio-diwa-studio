import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Loading placeholder shaped like the content it stands in for. */
@Component({
  selector: 'app-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-busy': 'true', role: 'status' },
  template: `
    <span class="sr-only">Loading…</span>
    @switch (variant()) {
      @case ('table') {
        <div class="panel overflow-hidden" aria-hidden="true">
          <div class="h-10 border-b border-line bg-[#fbfbfe]"></div>
          @for (row of rowList(); track row) {
            <div class="flex items-center gap-4 border-b border-line px-4 py-4 last:border-0">
              <div class="skeleton size-9 shrink-0 rounded-full"></div>
              <div class="flex-1 space-y-2">
                <div class="skeleton h-3.5 w-1/3"></div>
                <div class="skeleton h-3 w-1/2"></div>
              </div>
              <div class="skeleton hidden h-6 w-24 rounded-full sm:block"></div>
            </div>
          }
        </div>
      }
      @case ('form') {
        <div class="panel space-y-6 p-6" aria-hidden="true">
          @for (row of rowList(); track row) {
            <div class="space-y-2">
              <div class="skeleton h-3.5 w-40"></div>
              <div class="skeleton h-10 w-full"></div>
            </div>
          }
        </div>
      }
      @default {
        <div class="space-y-3" aria-hidden="true">
          @for (row of rowList(); track row) {
            <div class="skeleton h-4" [style.width.%]="row % 3 === 2 ? 60 : 100"></div>
          }
        </div>
      }
    }
  `,
})
export class Skeleton {
  readonly variant = input<'table' | 'form' | 'lines'>('lines');
  readonly rows = input(5);
  protected readonly rowList = computed(() => Array.from({ length: this.rows() }, (_, i) => i));
}
