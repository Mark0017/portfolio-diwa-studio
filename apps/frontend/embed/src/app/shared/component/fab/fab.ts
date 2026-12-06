import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { BoxSize } from '../../utils/widget-theme';
import { Icon } from '../icon/icon';

const NUDGE_DELAY_MS = 1800;

/** Floating launcher. Reports its own size so the loader can fit the iframe around it. */
@Component({
  selector: 'app-fab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '[class.is-left]': "side() === 'left'" },
  templateUrl: './fab.html',
  styleUrl: './fab.scss',
})
export class Fab {
  readonly name = input.required<string>();
  readonly avatarUrl = input<string | null>(null);
  readonly label = input<string | null>(null);
  readonly side = input<'left' | 'right'>('right');
  readonly unread = input(false);
  /**
   * The agent can talk. The face shows the agent's avatar, else the DIWA logo; this picks the
   * mic or chat icon only if the logo fails to load.
   */
  readonly voice = input(false);
  /** Play the one-time attention nudge. */
  readonly attention = input(false);

  readonly activate = output<void>();
  readonly resized = output<BoxSize>();

  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
  protected readonly avatarOk = signal(true);
  protected readonly logoOk = signal(true);
  protected readonly nudging = signal(false);
  protected readonly ariaLabel = computed(
    () => `${this.voice() ? 'Talk or chat with' : 'Open chat with'} ${this.name()}${this.unread() ? ' (new reply)' : ''}`,
  );

  private lastSize = '';

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const el = this.button().nativeElement;
      this.measure(el);
      const observer = new ResizeObserver(() => this.measure(el));
      observer.observe(el);
      const timer = this.attention() ? setTimeout(() => this.nudging.set(true), NUDGE_DELAY_MS) : undefined;
      destroyRef.onDestroy(() => {
        observer.disconnect();
        clearTimeout(timer);
      });
    });
  }

  focus(): void {
    this.button().nativeElement.focus({ preventScroll: true });
  }

  /** Re-reports the current size (e.g. after the launcher is shown again). */
  remeasure(): void {
    this.lastSize = '';
    this.measure(this.button().nativeElement);
  }

  private measure(el: HTMLElement): void {
    // Layout size (ignores hover / nudge transforms); 0 while hidden.
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    if (!size.width || !size.height) return;
    const key = `${size.width}x${size.height}`;
    if (key === this.lastSize) return;
    this.lastSize = key;
    this.resized.emit(size);
  }
}
