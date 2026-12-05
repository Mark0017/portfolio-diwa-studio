import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import type { OrbStyle } from '../../models/interface/agent.interface';
import type { AudioLevels, VoiceState } from '../../models/interface/voice.interface';
import { OrbRenderer } from './orb-renderer';

const SILENT: () => AudioLevels = () => ({ input: 0, output: 0 });
/** Frames closer together than this are skipped: caps high-refresh screens at ~60 fps. */
const MIN_FRAME_MS = 1000 / 62;

/**
 * The animated orb. Purely decorative for assistive technology (state is always spelled out
 * in text next to it), so the canvas is hidden from the accessibility tree.
 *
 * The loop runs only while `active` is true, pauses itself once a static look has settled,
 * and is naturally throttled by the browser when the frame or tab is hidden.
 */
@Component({
  selector: 'app-voice-orb',
  template: '<canvas #canvas aria-hidden="true"></canvas>',
  styles: `
    :host {
      display: block;
      position: relative;
      contain: strict;
    }
    canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VoiceOrb {
  readonly state = input<VoiceState>('idle');
  readonly variant = input<OrbStyle>('aurora');
  readonly primary = input('#2f6fe0');
  readonly secondary = input('#3cc6a0');
  readonly theme = input<'light' | 'dark'>('dark');
  /** Small launcher rendering with fewer details. */
  readonly mini = input(false);
  /** Animate only while visible. */
  readonly active = input(true);
  readonly levels = input<() => AudioLevels>(SILENT);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly renderer = new OrbRenderer();
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 0;
  private height = 0;
  private frame = 0;
  private last = 0;
  private ready = false;
  private reducedMotion = false;

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      const canvas = this.canvas().nativeElement;
      this.ctx = canvas.getContext('2d', { alpha: true });
      const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = motionQuery.matches;
      const onMotion = (event: MediaQueryListEvent) => {
        this.reducedMotion = event.matches;
        this.kick();
      };
      motionQuery.addEventListener('change', onMotion);

      const observer = new ResizeObserver(() => this.resize());
      observer.observe(canvas);
      this.resize();
      this.ready = true;
      this.kick();

      destroyRef.onDestroy(() => {
        observer.disconnect();
        motionQuery.removeEventListener('change', onMotion);
      });
    });

    effect(() => {
      // Any visual input change wakes the loop (it may have settled).
      this.state();
      this.variant();
      this.primary();
      this.secondary();
      this.theme();
      this.active();
      untracked(() => this.kick());
    });

    destroyRef.onDestroy(() => this.halt());
  }

  private resize(): void {
    const canvas = this.canvas().nativeElement;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (w !== canvas.width || h !== canvas.height) {
      canvas.width = w;
      canvas.height = h;
    }
    this.width = w;
    this.height = h;
    this.kick();
  }

  private kick(): void {
    if (!this.ready) return;
    if (!this.active()) {
      this.halt();
      return;
    }
    if (!this.frame) {
      this.last = 0;
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private halt(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const ctx = this.ctx;
    if (!ctx || !this.active()) return;
    if (this.last && now - this.last < MIN_FRAME_MS) {
      this.frame = requestAnimationFrame(this.tick);
      return;
    }
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;

    const state = this.state();
    this.renderer.update(dt, state, this.levels()(), this.reducedMotion);
    this.renderer.draw(ctx, this.width, this.height, {
      variant: this.variant(),
      primary: this.primary(),
      secondary: this.secondary(),
      theme: this.theme(),
      mini: this.mini(),
      reducedMotion: this.reducedMotion,
    });
    if (!this.renderer.settled(state)) this.frame = requestAnimationFrame(this.tick);
  };
}
