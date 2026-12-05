/**
 * Allow-list of Gemini models an agent may use. Admin input is always validated against this
 * list, so arbitrary model ids can never reach Gemini.
 *
 * Model ids come from the Gemini API docs (models + deprecations pages, checked 2026-12-05).
 * Google retires models regularly: override the lists without code changes with
 * GEMINI_TEXT_MODELS / GEMINI_LIVE_MODELS (comma-separated ids). The admin model picker also
 * marks each entry with whether the configured API key can currently see it (models.list).
 */

export type ThinkingLevelName = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export interface ModelInfo {
  id: string;
  label: string;
  kind: 'text' | 'live';
  stage: 'stable' | 'preview';
  description: string;
  thinkingLevels: ThinkingLevelName[];
  defaultThinkingLevel: ThinkingLevelName | null;
  /** temperature/topP/topK were deprecated for current Gemini generations (changelog 2026-07-21). */
  supportsSampling: boolean;
  /** Live models: whether speechConfig.languageCode is honoured. */
  supportsLanguageCode?: boolean;
}

const ALL_LEVELS: ThinkingLevelName[] = ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'];
const LMH: ThinkingLevelName[] = ['LOW', 'MEDIUM', 'HIGH'];

export const DEFAULT_TEXT_MODELS: ModelInfo[] = [
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    kind: 'text',
    stage: 'stable',
    description: 'Fast, capable general model. Recommended default for chat agents.',
    thinkingLevels: LMH,
    defaultThinkingLevel: 'MEDIUM',
    supportsSampling: false,
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    kind: 'text',
    stage: 'stable',
    description: 'Balanced speed and quality; supports minimal thinking for low latency.',
    thinkingLevels: ALL_LEVELS,
    defaultThinkingLevel: 'MEDIUM',
    supportsSampling: false,
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    kind: 'text',
    stage: 'stable',
    description: 'Lowest cost and latency. Good for FAQ-style assistants.',
    thinkingLevels: ALL_LEVELS,
    defaultThinkingLevel: 'MINIMAL',
    supportsSampling: false,
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    kind: 'text',
    stage: 'stable',
    description: 'Gemini 4 generation model with extended reasoning levels.',
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    defaultThinkingLevel: 'HIGH',
    supportsSampling: false,
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    kind: 'text',
    stage: 'stable',
    description: 'Gemini 4 generation model with a 1M-token context window.',
    thinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
    defaultThinkingLevel: 'HIGH',
    supportsSampling: false,
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    kind: 'text',
    stage: 'stable',
    description: 'Most capable reasoning model. Slower and more expensive.',
    thinkingLevels: LMH,
    defaultThinkingLevel: 'MEDIUM',
    supportsSampling: false,
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro (preview)',
    kind: 'text',
    stage: 'preview',
    description: 'Preview Pro model. Preview models can change or be retired at short notice.',
    thinkingLevels: LMH,
    defaultThinkingLevel: 'HIGH',
    supportsSampling: false,
  },
];

export const DEFAULT_LIVE_MODELS: ModelInfo[] = [
  {
    id: 'gemini-4-live',
    label: 'Gemini 4 Live',
    kind: 'live',
    stage: 'stable',
    description: 'Native-audio real-time voice model. Recommended for the voice orb.',
    thinkingLevels: ALL_LEVELS,
    defaultThinkingLevel: null,
    supportsSampling: false,
    supportsLanguageCode: true,
  },
  {
    id: 'gemini-3.8-live',
    label: 'Gemini 3.8 Live',
    kind: 'live',
    stage: 'stable',
    description: 'Previous-generation native-audio voice model.',
    thinkingLevels: [],
    defaultThinkingLevel: null,
    supportsSampling: false,
    supportsLanguageCode: true,
  },
];

/** The 30 classic prebuilt voices (newer Live models offer more; these remain supported). */
export const PREBUILT_VOICES: Array<{ name: string; style: string }> = [
  { name: 'Zephyr', style: 'Bright' },
  { name: 'Puck', style: 'Upbeat' },
  { name: 'Charon', style: 'Informative' },
  { name: 'Kore', style: 'Firm' },
  { name: 'Fenrir', style: 'Excitable' },
  { name: 'Leda', style: 'Youthful' },
  { name: 'Orus', style: 'Firm' },
  { name: 'Aoede', style: 'Breezy' },
  { name: 'Callirrhoe', style: 'Easy-going' },
  { name: 'Autonoe', style: 'Bright' },
  { name: 'Enceladus', style: 'Breathy' },
  { name: 'Iapetus', style: 'Clear' },
  { name: 'Umbriel', style: 'Easy-going' },
  { name: 'Algieba', style: 'Smooth' },
  { name: 'Despina', style: 'Smooth' },
  { name: 'Erinome', style: 'Clear' },
  { name: 'Algenib', style: 'Gravelly' },
  { name: 'Rasalgethi', style: 'Informative' },
  { name: 'Laomedeia', style: 'Upbeat' },
  { name: 'Achernar', style: 'Soft' },
  { name: 'Alnilam', style: 'Firm' },
  { name: 'Schedar', style: 'Even' },
  { name: 'Gacrux', style: 'Mature' },
  { name: 'Pulcherrima', style: 'Forward' },
  { name: 'Achird', style: 'Friendly' },
  { name: 'Zubenelgenubi', style: 'Casual' },
  { name: 'Vindemiatrix', style: 'Gentle' },
  { name: 'Sadachbia', style: 'Lively' },
  { name: 'Sadaltager', style: 'Knowledgeable' },
  { name: 'Sulafat', style: 'Warm' },
];

export const VOICE_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-AU', label: 'English (Australia)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'fil-PH', label: 'Filipino (Philippines)' },
  { code: 'es-US', label: 'Spanish (US)' },
  { code: 'es-ES', label: 'Spanish (Spain)' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'it-IT', label: 'Italian' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'ko-KR', label: 'Korean' },
  { code: 'cmn-CN', label: 'Mandarin Chinese' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'id-ID', label: 'Indonesian' },
];

function genericModel(id: string, kind: 'text' | 'live'): ModelInfo {
  return {
    id,
    label: id,
    kind,
    stage: id.includes('preview') ? 'preview' : 'stable',
    description: 'Configured through environment variables.',
    thinkingLevels: kind === 'text' ? LMH : [],
    defaultThinkingLevel: null,
    supportsSampling: false,
    supportsLanguageCode: kind === 'live' ? true : undefined,
  };
}

export interface ModelRegistry {
  text: ModelInfo[];
  live: ModelInfo[];
  defaultTextModel: string;
  defaultLiveModel: string;
}

export function buildModelRegistry(opts: {
  textOverride: string[];
  liveOverride: string[];
  defaultText?: string;
  defaultLive?: string;
}): ModelRegistry {
  const resolve = (ids: string[], defaults: ModelInfo[], kind: 'text' | 'live') =>
    ids.length ? ids.map((id) => defaults.find((m) => m.id === id) ?? genericModel(id, kind)) : defaults;

  const text = resolve(opts.textOverride, DEFAULT_TEXT_MODELS, 'text');
  const live = resolve(opts.liveOverride, DEFAULT_LIVE_MODELS, 'live');
  const defaultTextModel = text.some((m) => m.id === opts.defaultText) ? opts.defaultText! : text[0].id;
  const defaultLiveModel = live.some((m) => m.id === opts.defaultLive) ? opts.defaultLive! : live[0].id;
  return { text, live, defaultTextModel, defaultLiveModel };
}
