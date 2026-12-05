import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService, type ToastTone } from '../../core/ui/toast.service';

const ICONS: Record<ToastTone, string> = {
  success: 'bi-check-circle-fill',
  error: 'bi-exclamation-octagon-fill',
  info: 'bi-info-circle-fill',
  warning: 'bi-exclamation-triangle-fill',
};

@Component({
  selector: 'app-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" aria-relevant="additions">
      @for (toast of toasts.toasts(); track toast.id) {
        <div
          class="toast-card pointer-events-auto flex items-start gap-3 rounded-xl bg-night px-4 py-3 text-white"
          [attr.role]="toast.tone === 'error' ? 'alert' : 'status'"
        >
          <i class="bi mt-0.5" [class]="icon(toast.tone)" [class.text-live]="toast.tone === 'success'" [class.text-[#ff8a8a]]="toast.tone === 'error'" [class.text-[#f6c266]]="toast.tone === 'warning'" [class.text-[#8db4ff]]="toast.tone === 'info'" aria-hidden="true"></i>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold">{{ toast.title }}</p>
            @if (toast.message) {
              <p class="mt-0.5 text-[0.8125rem] text-[#c3cee8]">{{ toast.message }}</p>
            }
          </div>
          <button type="button" class="-mr-1 grid size-7 place-items-center rounded-md text-[#c3cee8] hover:bg-white/10 hover:text-white" (click)="toasts.dismiss(toast.id)" aria-label="Dismiss notification">
            <i class="bi bi-x-lg text-xs" aria-hidden="true"></i>
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toast-card { box-shadow: 0 16px 40px -16px rgba(11, 21, 48, 0.55); animation: toast-in 0.22s var(--ease-out); }
  `,
})
export class ToastHost {
  protected readonly toasts = inject(ToastService);
  protected icon(tone: ToastTone): string {
    return ICONS[tone];
  }
}
