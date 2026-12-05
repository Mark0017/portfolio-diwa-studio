import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { ConfirmService } from '../../core/ui/confirm.service';

/** Shared confirmation dialog, driven by ConfirmService. Uses the native <dialog> for focus trapping. */
@Component({
  selector: 'app-confirm-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog class="modal" aria-labelledby="confirm-title" aria-describedby="confirm-message" (close)="onClose()" (cancel)="onCancel($event)">
      @if (confirm.request(); as req) {
        <div class="modal-box max-w-md rounded-2xl p-6">
          <div class="flex items-start gap-4">
            <span
              class="grid size-10 shrink-0 place-items-center rounded-xl text-lg"
              [class]="req.tone === 'danger' ? 'bg-danger-wash text-danger-ink' : 'bg-signal-wash text-signal-ink'"
              aria-hidden="true"
            >
              <i class="bi" [class]="req.tone === 'danger' ? 'bi-exclamation-triangle' : 'bi-question-circle'"></i>
            </span>
            <div class="min-w-0">
              <h2 id="confirm-title" class="text-lg font-semibold">{{ req.title }}</h2>
              <p id="confirm-message" class="mt-1 text-sm text-ink-2">{{ req.message }}</p>
            </div>
          </div>
          @if (req.requireText) {
            <div class="field mt-5">
              <label class="field-label" for="confirm-text">
                Type <span class="kbd-inline">{{ req.requireText }}</span> to confirm
              </label>
              <input
                id="confirm-text"
                class="input"
                autocomplete="off"
                spellcheck="false"
                [value]="typed()"
                (input)="typed.set($any($event.target).value)"
                (keydown.enter)="canConfirm() && choose(true)"
              />
            </div>
          }
          <div class="mt-6 flex justify-end gap-2">
            <button type="button" class="btn btn-quiet" (click)="choose(false)">{{ req.cancelLabel ?? 'Cancel' }}</button>
            <button
              type="button"
              class="btn"
              [class.btn-error]="req.tone === 'danger'"
              [class.btn-primary]="req.tone !== 'danger'"
              [disabled]="!canConfirm()"
              (click)="choose(true)"
            >
              {{ req.confirmLabel ?? 'Confirm' }}
            </button>
          </div>
        </div>
        <form method="dialog" class="modal-backdrop bg-night/50">
          <button type="submit" tabindex="-1" aria-label="Close dialog">close</button>
        </form>
      }
    </dialog>
  `,
})
export class ConfirmDialog {
  protected readonly confirm = inject(ConfirmService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly typed = signal('');
  private settled = false;

  constructor() {
    effect(() => {
      const req = this.confirm.request();
      const el = this.dialog().nativeElement;
      if (req && !el.open) {
        this.typed.set('');
        this.settled = false;
        el.showModal();
      } else if (!req && el.open) {
        el.close();
      }
    });
  }

  protected canConfirm(): boolean {
    const req = this.confirm.request();
    return !!req && (!req.requireText || this.typed().trim() === req.requireText.trim());
  }

  protected choose(confirmed: boolean): void {
    const req = this.confirm.request();
    if (!req || this.settled) return;
    this.settled = true;
    req.resolve(confirmed);
  }

  protected onCancel(event: Event): void {
    event.preventDefault();
    this.choose(false);
  }

  protected onClose(): void {
    this.choose(false);
  }
}
