import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Sticky bar shown while a form has unsaved changes. */
@Component({
  selector: 'app-save-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dirty() || saving()) {
      <div class="save-bar mt-6" role="region" aria-label="Unsaved changes">
        <p class="flex items-center gap-2 text-sm">
          <span class="size-2 rounded-full bg-lime" aria-hidden="true"></span>
          @if (saving()) {
            Saving changes…
          } @else if (!valid()) {
            Fix the highlighted fields to save.
          } @else {
            You have unsaved changes.
          }
        </p>
        <div class="flex gap-2">
          <button type="button" class="btn btn-sm border-white/20 bg-transparent text-white hover:bg-white/10" [disabled]="saving()" (click)="discard.emit()">
            Discard
          </button>
          <button type="button" class="btn btn-sm btn-primary" [disabled]="saving() || !valid()" (click)="save.emit()">
            @if (saving()) {
              <span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
            }
            {{ saveLabel() }}
          </button>
        </div>
      </div>
    }
  `,
})
export class SaveBar {
  readonly dirty = input(false);
  readonly saving = input(false);
  readonly valid = input(true);
  readonly saveLabel = input('Save changes');
  readonly save = output<void>();
  readonly discard = output<void>();
}
