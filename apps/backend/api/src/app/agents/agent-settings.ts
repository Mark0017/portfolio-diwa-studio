import { PREBUILT_VOICES, type ModelRegistry } from '../gemini/model-registry';

/** Per-agent voice configuration (stored as JSON in agent_configurations.voice). */
export interface VoiceSettings {
  enabled: boolean;
  liveModel: string;
  voiceName: string;
  /** BCP-47 code such as "en-US"; null lets the model match the visitor. */
  languageCode: string | null;
  speakGreeting: boolean;
  /** Spoken greeting; falls back to the agent's greeting message. */
  greetingText: string | null;
  allowInterruptions: boolean;
  startSensitivity: 'DEFAULT' | 'LOW' | 'HIGH';
  endSensitivity: 'DEFAULT' | 'LOW' | 'HIGH';
  /** Silence before the model treats the visitor's turn as finished (200–3000 ms). */
  silenceDurationMs: number | null;
  /** Hard cap per voice session (1–15 minutes, also capped by VOICE_MAX_SESSION_SECONDS). */
  maxSessionMinutes: number;
  showTranscript: boolean;
  /** Extra guidance for spoken replies (pace, length, pronunciation). */
  voiceInstructions: string | null;
  /** Adapt to the caller's mood: native affective dialog where the model supports it, prompt guidance always. */
  emotionAware: boolean;
}

/** Per-agent look and feel for the widget, orb and portfolio cards. */
export interface AppearanceSettings {
  displayName: string | null;
  primaryColor: string;
  secondaryColor: string;
  theme: 'light' | 'dark' | 'auto';
  /** Panel background colour (hex) or null for the theme default. */
  background: string | null;
  bubbleStyle: 'rounded' | 'soft' | 'square';
  position: 'bottom-right' | 'bottom-left';
  size: 'compact' | 'standard' | 'large';
  launcherLabel: string | null;
  /** Short line under the agent name in the widget header. */
  welcomeMessage: string | null;
  showBranding: boolean;
  brandingText: string | null;
  orbStyle: 'aurora' | 'pulse' | 'minimal';
  /** Up to three questions offered as chips before the conversation starts. */
  suggestedQuestions: string[];
}

export interface DeploymentSettings {
  /** Lower per-conversation message cap for public visitors (null = server default). */
  maxMessagesPerConversation: number | null;
  /** Label for the portfolio "try it" button. */
  portfolioCtaLabel: string | null;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const LANG = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);

export function sanitizeVoice(input: unknown, registry: ModelRegistry): VoiceSettings {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const liveIds = registry.live.map((m) => m.id);
  const voiceNames = PREBUILT_VOICES.map((p) => p.name);
  return {
    enabled: bool(v['enabled'], false),
    liveModel: pick(v['liveModel'], liveIds, registry.defaultLiveModel),
    voiceName: pick(v['voiceName'], voiceNames, 'Zephyr'),
    languageCode: typeof v['languageCode'] === 'string' && LANG.test(v['languageCode']) ? v['languageCode'] : null,
    speakGreeting: bool(v['speakGreeting'], true),
    greetingText: text(v['greetingText'], 500),
    allowInterruptions: bool(v['allowInterruptions'], true),
    startSensitivity: pick(v['startSensitivity'], ['DEFAULT', 'LOW', 'HIGH'] as const, 'DEFAULT'),
    endSensitivity: pick(v['endSensitivity'], ['DEFAULT', 'LOW', 'HIGH'] as const, 'DEFAULT'),
    silenceDurationMs: v['silenceDurationMs'] == null ? null : clamp(v['silenceDurationMs'], 200, 3000, 800),
    maxSessionMinutes: clamp(v['maxSessionMinutes'], 1, 15, 5),
    showTranscript: bool(v['showTranscript'], true),
    voiceInstructions: text(v['voiceInstructions'], 2000),
    emotionAware: bool(v['emotionAware'], false),
  };
}

export function sanitizeAppearance(input: unknown): AppearanceSettings {
  const a = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const color = (value: unknown, fallback: string) =>
    typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback;
  return {
    displayName: text(a['displayName'], 120),
    primaryColor: color(a['primaryColor'], '#4f46e5'),
    secondaryColor: color(a['secondaryColor'], '#06b6d4'),
    theme: pick(a['theme'], ['light', 'dark', 'auto'] as const, 'light'),
    background: typeof a['background'] === 'string' && HEX.test(a['background']) ? a['background'].toLowerCase() : null,
    bubbleStyle: pick(a['bubbleStyle'], ['rounded', 'soft', 'square'] as const, 'rounded'),
    position: pick(a['position'], ['bottom-right', 'bottom-left'] as const, 'bottom-right'),
    size: pick(a['size'], ['compact', 'standard', 'large'] as const, 'standard'),
    launcherLabel: text(a['launcherLabel'], 40),
    welcomeMessage: text(a['welcomeMessage'], 200),
    showBranding: bool(a['showBranding'], true),
    brandingText: text(a['brandingText'], 60),
    orbStyle: pick(a['orbStyle'], ['aurora', 'pulse', 'minimal'] as const, 'aurora'),
    suggestedQuestions: (Array.isArray(a['suggestedQuestions']) ? a['suggestedQuestions'] : [])
      .map((q) => text(q, 80))
      .filter((q): q is string => q !== null)
      .slice(0, 3),
  };
}

export function sanitizeDeploymentSettings(input: unknown): DeploymentSettings {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    maxMessagesPerConversation:
      s['maxMessagesPerConversation'] == null ? null : clamp(s['maxMessagesPerConversation'], 2, 500, 60),
    portfolioCtaLabel: text(s['portfolioCtaLabel'], 40),
  };
}

/** Merges a partial update onto stored JSON before sanitising. */
export function mergeJson(stored: unknown, patch: object | undefined): Record<string, unknown> {
  const base = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  if (!patch) return { ...base };
  const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
  return { ...base, ...clean };
}
