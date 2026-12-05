import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-error-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="alert" class="flex flex-col items-start gap-3 rounded-xl border border-danger-wash bg-danger-wash/60 p-5 sm:flex-row sm:items-center">
      <i class="bi bi-exclamation-triangle text-xl text-danger-ink" aria-hidden="true"></i>
      <div class="min-w-0 flex-1">
        <p class="font-semibold text-ink">{{ title() }}</p>
        <p class="text-sm text-ink-2">{{ message() }}</p>
      </div>
      @if (retryable()) {
        <button type="button" class="btn btn-sm btn-quiet" (click)="retry.emit()">
          <i class="bi bi-arrow-clockwise" aria-hidden="true"></i> Try again
        </button>
      }
    </div>
  `,
})
export class ErrorState {
  readonly title = input("Couldn't load this");
  readonly message = input.required<string>();
  readonly retryable = input(true);
  readonly retry = output<void>();
}
