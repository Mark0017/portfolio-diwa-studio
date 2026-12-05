/** Small colour helpers for the orb renderer and the themed panel (sRGB, 0–255 channels). */

export type Rgb = readonly [number, number, number];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value.trim());
}

export function parseHex(hex: string, fallback: Rgb = [47, 111, 224]): Rgb {
  const value = hex.trim();
  if (!HEX.test(value)) return fallback;
  const h = value.length === 4 ? value.slice(1).replace(/./g, (c) => c + c) : value.slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function rgba(c: Rgb, alpha = 1): string {
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/** WCAG relative luminance (0–1). */
export function luminance(c: Rgb): number {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
}

/** Text colour (white or ink) with the better contrast on `background`. */
export function readableOn(background: Rgb): string {
  const l = luminance(background);
  const onWhite = 1.05 / (l + 0.05);
  const onInk = (l + 0.05) / (luminance([11, 21, 48]) + 0.05);
  return onWhite >= onInk ? '#ffffff' : '#0b1530';
}

/**
 * Applies the orb's state grading: `sat` 0–1 (0 = grey), `tint` 0–1 towards `tintColor`,
 * `bright` multiplier.
 */
export function grade(c: Rgb, sat: number, tint: number, tintColor: Rgb, bright: number): Rgb {
  const grey = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
  let out: Rgb = [grey + (c[0] - grey) * sat, grey + (c[1] - grey) * sat, grey + (c[2] - grey) * sat];
  if (tint > 0) out = mix(out, tintColor, tint);
  return [Math.min(255, out[0] * bright), Math.min(255, out[1] * bright), Math.min(255, out[2] * bright)];
}

export function toHex(c: Rgb): string {
  return '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}
