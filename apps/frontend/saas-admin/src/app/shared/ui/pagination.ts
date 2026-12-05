import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatNumber } from '../utils/format';

@Component({
  selector: 'app-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (total() > 0) {
      <nav class="flex flex-col items-center justify-between gap-3 px-1 py-3 sm:flex-row" aria-label="Pagination">
        <p class="text-sm text-ink-2">{{ summary() }}</p>
        @if (totalPages() > 1) {
          <div class="join">
            <button
              type="button"
              class="btn btn-sm btn-quiet join-item"
              [disabled]="page() <= 1"
              (click)="pageChange.emit(page() - 1)"
              aria-label="Previous page"
            >
              <i class="bi bi-chevron-left" aria-hidden="true"></i>
            </button>
            @for (p of pages(); track $index) {
              @if (p === 0) {
                <span class="btn btn-sm btn-quiet join-item pointer-events-none" aria-hidden="true">…</span>
              } @else {
                <button
                  type="button"
                  class="btn btn-sm join-item"
                  [class.btn-primary]="p === page()"
                  [class.btn-quiet]="p !== page()"
                  [attr.aria-current]="p === page() ? 'page' : null"
                  (click)="pageChange.emit(p)"
                >
                  {{ p }}
                </button>
              }
            }
            <button
              type="button"
              class="btn btn-sm btn-quiet join-item"
              [disabled]="page() >= totalPages()"
              (click)="pageChange.emit(page() + 1)"
              aria-label="Next page"
            >
              <i class="bi bi-chevron-right" aria-hidden="true"></i>
            </button>
          </div>
        }
      </nav>
    }
  `,
})
export class Pagination {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly total = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly noun = input('items');
  readonly pageChange = output<number>();

  protected readonly summary = computed(() => {
    const start = (this.page() - 1) * this.pageSize() + 1;
    const end = Math.min(this.total(), this.page() * this.pageSize());
    return `Showing ${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(this.total())} ${this.noun()}`;
  });

  /** Page numbers with 0 standing for a gap. */
  protected readonly pages = computed(() => {
    const total = this.totalPages();
    const current = this.page();
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const set = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total));
    const sorted = [...set].sort((a, b) => a - b);
    const out: number[] = [];
    sorted.forEach((p, i) => {
      if (i > 0 && p - sorted[i - 1] > 1) out.push(0);
      out.push(p);
    });
    return out;
  });
}
