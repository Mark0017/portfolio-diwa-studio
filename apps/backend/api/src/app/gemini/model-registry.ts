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
  /**
   * Live models: whether `enableAffectiveDialog` (emotion-aware voice) is supported. Google
   * removed it in Gemini 4 Live and 3.8 Live and says to omit the setting there.
   */
  supportsAffectiveDialog?: boolean;
  /**
   * Live models: whether reported token counts match what was sent, so that a limit in tokens can be
   * set (see rereadLimit). Gemini 4 Live reported 2-3 times as many in our tests (2026-12-31): the
   * same limit would make it forget far too early. Leave unset for models that were not tested.
   */
  exactTokenCounts?: boolean;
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

/**
 * Text models to try, in order, when an agent's own model is out of quota or overloaded (both vary
 * by model). The first is a step up from the default; the rest keep visitors answered. Gemini 4 Neon
 * and Carbon are left out on purpose: they have no free tier and cost several times more.
 */
export const FALLBACK_TEXT_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];

export const DEFAULT_LIVE_MODELS: ModelInfo[] = [
  {
    id: 'gemini-live-1',
    label: 'Gemini Live 1',
    kind: 'live',
    stage: 'stable',
    description: 'Recommended for voice. Uses the fewest tokens, and what it reads again during a call is discounted.',
    thinkingLevels: ALL_LEVELS,
    defaultThinkingLevel: null,
    supportsSampling: false,
    supportsLanguageCode: true,
    exactTokenCounts: true,
  },
  {
    id: 'gemini-4-live',
    label: 'Gemini 4 Live',
    kind: 'live',
    stage: 'stable',
    description: 'Native-audio real-time voice model. Same prices as Gemini Live 1, without the discount.',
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
  {
    id: 'gemini-2.5-flash-native-audio-preview-12-2025',
    label: 'Gemini 2.5 Flash Live',
    kind: 'live',
    stage: 'preview',
    description: 'Older preview voice model. The only one with built-in emotion-aware voice.',
    thinkingLevels: [],
    defaultThinkingLevel: null,
    supportsSampling: false,
    // Native-audio 2.5 picks the spoken language itself and ignores languageCode.
    supportsLanguageCode: false,
    supportsAffectiveDialog: true,
  },
];

export interface PrebuiltVoice {
  name: string;
  gender: 'Female' | 'Male';
  style: string;
}

/**
 * The 30 classic prebuilt voices (newer Live models offer more; these remain supported).
 * Styles: Gemini API speech-generation docs. Genders: Google Cloud Chirp 3 HD voice list,
 * which uses the same 30 names. Google does not document pitch for these voices.
 */
export const PREBUILT_VOICES: PrebuiltVoice[] = [
  { name: 'Zephyr', gender: 'Female', style: 'Bright' },
  { name: 'Puck', gender: 'Male', style: 'Upbeat' },
  { name: 'Charon', gender: 'Male', style: 'Informative' },
  { name: 'Kore', gender: 'Female', style: 'Firm' },
  { name: 'Fenrir', gender: 'Male', style: 'Excitable' },
  { name: 'Leda', gender: 'Female', style: 'Youthful' },
  { name: 'Orus', gender: 'Male', style: 'Firm' },
  { name: 'Aoede', gender: 'Female', style: 'Breezy' },
  { name: 'Callirrhoe', gender: 'Female', style: 'Easy-going' },
  { name: 'Autonoe', gender: 'Female', style: 'Bright' },
  { name: 'Enceladus', gender: 'Male', style: 'Breathy' },
  { name: 'Iapetus', gender: 'Male', style: 'Clear' },
  { name: 'Umbriel', gender: 'Male', style: 'Easy-going' },
  { name: 'Algieba', gender: 'Male', style: 'Smooth' },
  { name: 'Despina', gender: 'Female', style: 'Smooth' },
  { name: 'Erinome', gender: 'Female', style: 'Clear' },
  { name: 'Algenib', gender: 'Male', style: 'Gravelly' },
  { name: 'Rasalgethi', gender: 'Male', style: 'Informative' },
  { name: 'Laomedeia', gender: 'Female', style: 'Upbeat' },
  { name: 'Achernar', gender: 'Female', style: 'Soft' },
  { name: 'Alnilam', gender: 'Male', style: 'Firm' },
  { name: 'Schedar', gender: 'Male', style: 'Even' },
  { name: 'Gacrux', gender: 'Female', style: 'Mature' },
  { name: 'Pulcherrima', gender: 'Female', style: 'Forward' },
  { name: 'Achird', gender: 'Male', style: 'Friendly' },
  { name: 'Zubenelgenubi', gender: 'Male', style: 'Casual' },
  { name: 'Vindemiatrix', gender: 'Female', style: 'Gentle' },
  { name: 'Sadachbia', gender: 'Male', style: 'Lively' },
  { name: 'Sadaltager', gender: 'Male', style: 'Knowledgeable' },
  { name: 'Sulafat', gender: 'Female', style: 'Warm' },
];

/** Languages an agent can be set to, for chat and voice. */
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
