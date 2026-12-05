import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { ToastService } from '../../core/ui/toast.service';

@Component({
  selector: 'app-code-block',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="code-surface overflow-hidden">
      <div class="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2">
        <span class="text-xs font-semibold text-[#9fb2dd]">{{ label() }}</span>
        <button type="button" class="btn btn-xs border-white/15 bg-white/10 text-white hover:bg-white/20" (click)="copy()">
          <i class="bi" [class]="copied() ? 'bi-check2' : 'bi-clipboard'" aria-hidden="true"></i>
          {{ copied() ? 'Copied' : 'Copy' }}
        </button>
      </div>
      <pre class="scroll-thin overflow-x-auto px-4 py-3"><code>{{ code() }}</code></pre>
      <span class="sr-only" aria-live="polite">{{ copied() ? label() + ' copied to clipboard' : '' }}</span>
    </div>
  `,
})
export class CodeBlock {
  private readonly toast = inject(ToastService);
  readonly code = input.required<string>();
  readonly label = input('Code');
  protected readonly copied = signal(false);

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.code());
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.toast.error('Copy failed', 'Your browser blocked clipboard access. Select the code and copy it manually.');
    }
  }
}
