import type { OrbStyle } from '../../models/interface/agent.interface';
import type { AudioLevels, VoiceState } from '../../models/interface/voice.interface';
import { grade, mix, parseHex, rgba, type Rgb } from '../../utils/color';

/**
 * Canvas 2D renderer for the voice orb.
 *
 * Every visual quantity is a continuous parameter eased towards a per-state target, so state
 * changes cross-fade instead of cutting. Audio levels drive `energy` with a fast attack and a
 * slower release. The renderer reports when it has settled into a static look (disconnected)
 * so the component can stop the animation loop entirely.
 */

interface Look {
  /** Rotation / orbit speed (processing ≈ 1). */
  swirl: number;
  /** Outer glow strength. */
  glow: number;
  /** Saturation (1 = brand colours, 0 = grey). */
  sat: number;
  /** Red tint amount (error). */
  tint: number;
  /** Brightness multiplier. */
  bright: number;
  /** Time scale of all flowing motion (0 = frozen). */
  motion: number;
  /** Idle breathing amplitude. */
  breath: number;
}

const LOOKS: Record<VoiceState, Look> = {
  idle: { swirl: 0.12, glow: 0.55, sat: 1, tint: 0, bright: 1, motion: 0.55, breath: 1 },
  connecting: { swirl: 0.85, glow: 0.6, sat: 0.9, tint: 0, bright: 0.95, motion: 1, breath: 0.3 },
  listening: { swirl: 0.2, glow: 0.7, sat: 1, tint: 0, bright: 1, motion: 0.85, breath: 0.35 },
  processing: { swirl: 1, glow: 0.72, sat: 1, tint: 0, bright: 1, motion: 1, breath: 0.2 },
  speaking: { swirl: 0.32, glow: 0.92, sat: 1, tint: 0, bright: 1.06, motion: 1, breath: 0.1 },
  error: { swirl: 0.03, glow: 0.4, sat: 0.2, tint: 0.5, bright: 0.86, motion: 0.3, breath: 0.35 },
  disconnected: { swirl: 0, glow: 0.12, sat: 0.12, tint: 0, bright: 0.52, motion: 0, breath: 0 },
};

const KEYS = Object.keys(LOOKS.idle) as (keyof Look)[];
const ERROR_RED: Rgb = [229, 72, 77];
const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [11, 21, 48];
const TAU = Math.PI * 2;
const SHAKE_SECONDS = 0.75;

export interface OrbPaintOptions {
  variant: OrbStyle;
  primary: string;
  secondary: string;
  theme: 'light' | 'dark';
  mini: boolean;
  reducedMotion: boolean;
}

export class OrbRenderer {
  private look: Look = { ...LOOKS.idle };
  private energy = 0;
  /** Flowing time (scaled by `motion`). */
  private time = Math.random() * 100;
  /** Accumulated rotation angle. */
  private spin = 0;
  /** Accumulated ring phase (pulse variant). */
  private ringPhase = 0;
  private shake = 0;
  private lastState: VoiceState = 'idle';
  private colorKey = '';
  private base: { primary: Rgb; secondary: Rgb } = { primary: [47, 111, 224], secondary: [60, 198, 160] };

  update(dt: number, state: VoiceState, levels: AudioLevels, reducedMotion: boolean): void {
    const target = LOOKS[state];
    const ease = 1 - Math.exp(-dt * 4.5);
    for (const key of KEYS) {
      let goal = target[key];
      if (reducedMotion && (key === 'motion' || key === 'swirl')) goal *= 0.35;
      if (reducedMotion && key === 'breath') goal *= 0.5;
      this.look[key] += (goal - this.look[key]) * ease;
    }

    let energyGoal = 0;
    if (state === 'listening') energyGoal = levels.input;
    else if (state === 'speaking') energyGoal = levels.output;
    else if (state === 'processing' || state === 'connecting') energyGoal = 0.1 + 0.05 * Math.sin(this.time * 2.6);
    if (reducedMotion) energyGoal *= 0.45;
    const rate = energyGoal > this.energy ? 16 : 5;
    this.energy += (energyGoal - this.energy) * (1 - Math.exp(-dt * rate));

    this.time += dt * this.look.motion;
    this.spin += dt * (0.12 + this.look.swirl * 2.3) * Math.max(this.look.motion, 0.05);
    this.ringPhase += dt * (0.16 + this.look.swirl * 0.25 + this.energy * 0.9) * this.look.motion;

    if (state === 'error' && this.lastState !== 'error' && !reducedMotion) this.shake = SHAKE_SECONDS;
    this.shake = Math.max(0, this.shake - dt);
    this.lastState = state;
  }

  /** True once nothing visible changes any more, so the loop can sleep. */
  settled(state: VoiceState): boolean {
    if (state !== 'disconnected') return false;
    const target = LOOKS[state];
    return this.energy < 0.002 && this.shake === 0 && KEYS.every((k) => Math.abs(this.look[k] - target[k]) < 0.004);
  }

  draw(ctx: CanvasRenderingContext2D, width: number, height: number, options: OrbPaintOptions): void {
    const key = options.primary + options.secondary;
    if (key !== this.colorKey) {
      this.colorKey = key;
      this.base = { primary: parseHex(options.primary), secondary: parseHex(options.secondary, [60, 198, 160]) };
    }
    const { sat, tint, bright } = this.look;
    const c1 = grade(this.base.primary, sat, tint, ERROR_RED, bright);
    const c2 = grade(this.base.secondary, sat, tint, ERROR_RED, bright);
    const c3 = mix(mix(c1, c2, 0.5), WHITE, 0.28);
    const deep = mix(c1, INK, options.theme === 'dark' ? 0.62 : 0.45);

    const size = Math.min(width, height);
    const shakeAmp = this.shake > 0 ? Math.pow(this.shake / SHAKE_SECONDS, 2) * size * 0.022 : 0;
    const cx = width / 2 + Math.sin(this.shake * 46) * shakeAmp;
    const cy = height / 2;
    const breathing = this.look.breath * 0.03 * Math.sin(this.time * 1.35);
    const r = size * 0.3 * (1 + this.energy * 0.15 + breathing);

    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
    this.drawGlow(ctx, cx, cy, r, c1, c2, options.theme);

    if (options.variant === 'pulse') this.drawPulse(ctx, cx, cy, r, size, c1, c2, c3, deep, options.mini);
    else if (options.variant === 'minimal') this.drawMinimal(ctx, cx, cy, r, c1, c2, c3, deep);
    else this.drawAurora(ctx, cx, cy, r, size, c1, c2, c3, deep, options.mini);

    this.drawOrbit(ctx, cx, cy, r, size, c2, c3, options.mini);
  }

  // ------------------------------------------------------------ layers

  private drawGlow(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, c1: Rgb, c2: Rgb, theme: 'light' | 'dark'): void {
    const strength = this.look.glow * (0.55 + this.energy * 0.6) * (theme === 'dark' ? 0.55 : 0.4);
    const g = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r * 1.62);
    g.addColorStop(0, rgba(mix(c1, c2, 0.4), strength));
    g.addColorStop(0.45, rgba(c2, strength * 0.35));
    g.addColorStop(1, rgba(c2, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r * 1.7, cy - r * 1.7, r * 3.4, r * 3.4);
  }

  /** Flowing gradient blobs inside a softly deforming membrane. */
  private drawAurora(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    size: number,
    c1: Rgb,
    c2: Rgb,
    c3: Rgb,
    deep: Rgb,
    mini: boolean,
  ): void {
    const deform = (0.014 + this.energy * 0.075 + this.look.swirl * 0.018) * Math.min(1, this.look.motion * 2 + 0.2);
    ctx.save();
    this.blobPath(ctx, cx, cy, r, deform, mini ? 40 : 72);
    ctx.clip();

    const base = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.05);
    base.addColorStop(0, rgba(c3));
    base.addColorStop(0.55, rgba(c1));
    base.addColorStop(1, rgba(deep));
    ctx.fillStyle = base;
    ctx.fillRect(cx - r * 1.2, cy - r * 1.2, r * 2.4, r * 2.4);

    ctx.globalCompositeOperation = 'screen';
    const colors = [c2, c3, c1, mix(c2, WHITE, 0.35)];
    const count = mini ? 3 : 5;
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? 1 : -0.72;
      const angle = this.spin * dir + (i * TAU) / count;
      const orbit = r * (0.34 + 0.2 * Math.sin(this.time * (0.55 + i * 0.12) + i * 1.3));
      const bx = cx + Math.cos(angle) * orbit;
      const by = cy + Math.sin(angle * 1.07 + i) * orbit * 0.9;
      const br = r * (0.5 + 0.14 * Math.sin(this.time * 0.85 + i * 1.7) + this.energy * 0.28);
      const col = colors[i % colors.length];
      const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      g.addColorStop(0, rgba(col, 0.8));
      g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(bx - br, by - br, br * 2, br * 2);
    }

    ctx.globalCompositeOperation = 'source-over';
    this.highlight(ctx, cx, cy, r, 0.32);
    ctx.restore();

    this.blobPath(ctx, cx, cy, r, deform, mini ? 40 : 72);
    ctx.strokeStyle = rgba(mix(c2, WHITE, 0.45), 0.28 + this.energy * 0.35);
    ctx.lineWidth = Math.max(1, size * 0.006);
    ctx.stroke();
  }

  /** Core sphere with concentric rings rippling outwards. */
  private drawPulse(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    size: number,
    c1: Rgb,
    c2: Rgb,
    c3: Rgb,
    deep: Rgb,
    mini: boolean,
  ): void {
    const rings = mini ? 2 : 4;
    const core = r * 0.7;
    const strength = (0.22 + this.energy * 0.65 + this.look.glow * 0.15) * Math.min(1, this.look.motion + 0.25);
    for (let i = 0; i < rings; i++) {
      const p = (((this.ringPhase + i / rings) % 1) + 1) % 1;
      const radius = core + p * r * 0.78;
      const alpha = Math.pow(1 - p, 1.6) * strength;
      if (alpha < 0.01) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.strokeStyle = rgba(i % 2 ? c1 : c2, alpha);
      ctx.lineWidth = size * (0.004 + 0.012 * (1 - p)) * (1 + this.energy * 0.8);
      ctx.stroke();
    }

    const g = ctx.createRadialGradient(cx - core * 0.35, cy - core * 0.4, core * 0.05, cx, cy, core);
    g.addColorStop(0, rgba(mix(c3, WHITE, 0.25)));
    g.addColorStop(0.5, rgba(mix(c1, c2, 0.35)));
    g.addColorStop(1, rgba(deep));
    ctx.beginPath();
    ctx.arc(cx, cy, core, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, core * 0.86, 0, TAU);
    ctx.strokeStyle = rgba(WHITE, 0.12 + this.energy * 0.2);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.stroke();
  }

  /** A simple gradient sphere with a soft glow. */
  private drawMinimal(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, c1: Rgb, c2: Rgb, c3: Rgb, deep: Rgb): void {
    const sr = r * 0.92;
    const g = ctx.createRadialGradient(cx - sr * 0.35, cy - sr * 0.42, sr * 0.04, cx, cy, sr);
    g.addColorStop(0, rgba(mix(c3, WHITE, 0.5)));
    g.addColorStop(0.32, rgba(c2));
    g.addColorStop(0.74, rgba(c1));
    g.addColorStop(1, rgba(deep));
    ctx.beginPath();
    ctx.arc(cx, cy, sr, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    ctx.clip();
    const bounce = ctx.createRadialGradient(cx + sr * 0.25, cy + sr * 0.75, 0, cx + sr * 0.25, cy + sr * 0.75, sr * 0.8);
    bounce.addColorStop(0, rgba(c2, 0.35 + this.energy * 0.3));
    bounce.addColorStop(1, rgba(c2, 0));
    ctx.fillStyle = bounce;
    ctx.fillRect(cx - sr, cy - sr, sr * 2, sr * 2);
    ctx.restore();
  }

  /** Two comet arcs orbiting the orb, faded in while processing / connecting. */
  private drawOrbit(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, size: number, c2: Rgb, c3: Rgb, mini: boolean): void {
    const presence = Math.max(0, Math.min(1, (this.look.swirl - 0.4) / 0.6));
    if (presence < 0.01) return;
    const radius = r * 1.17;
    const segments = mini ? 7 : 14;
    const arc = 1.5;
    const step = arc / segments;
    ctx.lineCap = 'round';
    for (let k = 0; k < 2; k++) {
      const head = this.spin * 1.5 + k * Math.PI;
      const col = k ? c2 : c3;
      for (let s = 0; s < segments; s++) {
        const fade = 1 - s / segments;
        const end = head - s * step;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, end - step * 1.05, end);
        ctx.strokeStyle = rgba(col, presence * Math.pow(fade, 1.5) * 0.9);
        ctx.lineWidth = size * 0.012 * (0.4 + 0.6 * fade);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'butt';
  }

  private highlight(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, alpha: number): void {
    const hx = cx - r * 0.34;
    const hy = cy - r * 0.42;
    const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.75);
    g.addColorStop(0, rgba(WHITE, alpha));
    g.addColorStop(1, rgba(WHITE, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  private blobPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, deform: number, points: number): void {
    const t = this.time;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const a = (i / points) * TAU;
      const wobble =
        0.55 * Math.sin(3 * a + t * 1.3) + 0.3 * Math.sin(5 * a - t * 1.7 + 1) + 0.15 * Math.sin(7 * a + t * 2.3 + 2);
      const rr = r * (1 + deform * wobble);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}
