import type { AppearanceSettings, BubbleStyle, WidgetSize } from '../models/interface/agent.interface';
import { INK, PAPER, contrast, isDark, isHex, mix, textOn } from './color';

/** Brand defaults (DIWA AI Agents); the agent's own appearance overrides them. */
export const BRAND = {
  blue: '#2f6fe0',
  teal: '#3cc6a0',
  lime: '#b6f06a',
  navy: INK,
} as const;

export interface BoxSize {
  width: number;
  height: number;
}

/** Visible panel size per `appearance.size`. */
export const PANEL_SIZES: Record<WidgetSize, BoxSize> = {
  compact: { width: 360, height: 560 },
  standard: { width: 400, height: 640 },
  large: { width: 440, height: 720 },
};

/** Transparent space kept around the launcher / panel inside the iframe (shadow + screen margin). */
export const LAUNCHER_GUTTER = 16;
export const PANEL_GUTTER = 20;

/** Corner radii per bubble style: [radius, tight "tail" corner]. */
const RADII: Record<BubbleStyle, { bubble: [number, number]; panel: [number, number]; launcher: [number, number] }> = {
  rounded: { bubble: [18, 6], panel: [22, 8], launcher: [28, 8] },
  soft: { bubble: [12, 4], panel: [14, 6], launcher: [18, 6] },
  square: { bubble: [6, 2], panel: [8, 3], launcher: [10, 3] },
};

const DARK_SURFACE = '#101c30';

export function panelSize(size: WidgetSize | undefined): BoxSize {
  return PANEL_SIZES[size ?? 'standard'] ?? PANEL_SIZES.standard;
}

/** CSS custom properties for the widget root, derived from the agent's appearance. */
export function widgetTheme(appearance: AppearanceSettings, prefersDark: boolean): Record<string, string> {
  const primary = isHex(appearance.primaryColor) ? appearance.primaryColor : BRAND.blue;
  const secondary = isHex(appearance.secondaryColor) ? appearance.secondaryColor : BRAND.teal;
  const dark = appearance.theme === 'dark' || (appearance.theme === 'auto' && prefersDark);
  const surface = isHex(appearance.background) ? appearance.background : dark ? DARK_SURFACE : PAPER;
  const darkSurface = isDark(surface);
  const fg = darkSurface ? '#e8eef8' : INK;
  const radii = RADII[appearance.bubbleStyle] ?? RADII.rounded;
  const size = panelSize(appearance.size);

  return {
    '--diwa-primary': primary,
    '--diwa-on-primary': textOn(primary),
    '--diwa-secondary': secondary,
    '--diwa-on-secondary': textOn(secondary),
    '--diwa-surface': surface,
    '--diwa-fg': fg,
    '--diwa-muted': mix(surface, fg, 0.7),
    '--diwa-raised': mix(surface, fg, darkSurface ? 0.1 : 0.055),
    '--diwa-sunken': mix(surface, fg, darkSurface ? 0.16 : 0.08),
    '--diwa-line': mix(surface, fg, darkSurface ? 0.18 : 0.11),
    // Links / focus rings fall back to the text colour when the brand colour is too faint here.
    '--diwa-accent': contrast(primary, surface) >= 3 ? primary : fg,
    '--diwa-danger': darkSurface ? '#ff8a8a' : '#b42318',
    '--diwa-danger-bg': darkSurface ? '#3a1d24' : '#fdecea',
    '--diwa-panel-w': `${size.width}px`,
    '--diwa-panel-h': `${size.height}px`,
    '--diwa-gutter-launcher': `${LAUNCHER_GUTTER}px`,
    '--diwa-gutter-panel': `${PANEL_GUTTER}px`,
    '--diwa-r-bubble': `${radii.bubble[0]}px`,
    '--diwa-r-bubble-tail': `${radii.bubble[1]}px`,
    '--diwa-r-panel': `${radii.panel[0]}px`,
    '--diwa-r-panel-tail': `${radii.panel[1]}px`,
    '--diwa-r-launcher': `${radii.launcher[0]}px`,
    '--diwa-r-launcher-tail': `${radii.launcher[1]}px`,
    'color-scheme': darkSurface ? 'dark' : 'light',
  };
}
