import type { AppearanceSettings, OrbAppearance, OrbStyle, WidgetPosition } from '../models/interface/agent.interface';
import { isHexColor } from './color';

/** DIWA AI Agents brand palette: the defaults whenever an agent has no appearance of its own. */
export const BRAND = {
  blue: '#2f6fe0',
  teal: '#3cc6a0',
  lime: '#b6f06a',
  navy: '#152946',
  ink: '#0b1530',
  name: 'DIWA AI Agents',
} as const;

const ORB_STYLES: readonly OrbStyle[] = ['aurora', 'pulse', 'minimal'];
const POSITIONS: readonly WidgetPosition[] = ['bottom-right', 'bottom-left'];

/** Merges an agent's (possibly partial) appearance over the brand defaults, validating each field. */
export function resolveAppearance(
  appearance: Partial<AppearanceSettings> | null | undefined,
  options: { displayName?: string | null; prefersDark: boolean; defaultTheme?: 'light' | 'dark' },
): OrbAppearance {
  const a = appearance ?? {};
  const theme = a.theme === 'light' || a.theme === 'dark' ? a.theme : a.theme === 'auto' ? (options.prefersDark ? 'dark' : 'light') : (options.defaultTheme ?? 'dark');
  return {
    displayName: clean(a.displayName) ?? clean(options.displayName) ?? 'Voice assistant',
    primary: isHexColor(a.primaryColor) ? a.primaryColor.trim() : BRAND.blue,
    secondary: isHexColor(a.secondaryColor) ? a.secondaryColor.trim() : BRAND.teal,
    orbStyle: a.orbStyle && ORB_STYLES.includes(a.orbStyle) ? a.orbStyle : 'aurora',
    theme,
    position: a.position && POSITIONS.includes(a.position) ? a.position : 'bottom-right',
    launcherLabel: clean(a.launcherLabel),
    welcomeMessage: clean(a.welcomeMessage),
    showBranding: a.showBranding ?? true,
    brandingText: clean(a.brandingText) ?? `Powered by ${BRAND.name}`,
  };
}

function clean(value: string | null | undefined): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text : null;
}
