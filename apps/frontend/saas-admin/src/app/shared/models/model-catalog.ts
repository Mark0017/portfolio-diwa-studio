export type ThinkingLevel = 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export interface ModelInfo {
  id: string;
  label: string;
  kind: 'text' | 'live';
  stage: 'stable' | 'preview';
  description: string;
  thinkingLevels: ThinkingLevel[];
  defaultThinkingLevel: ThinkingLevel | null;
  /** Temperature is only applied when true. */
  supportsSampling: boolean;
  supportsLanguageCode?: boolean;
  /** Live models: built-in emotion-aware voice (Gemini affective dialog). */
  supportsAffectiveDialog?: boolean;
  /** null = unknown (Gemini not configured or the model list failed). */
  available: boolean | null;
}

export interface VoiceOption {
  name: string;
  gender: 'Female' | 'Male';
  style: string;
}

export interface LanguageOption {
  code: string;
  label: string;
}

/** GET /admin/models */
export interface ModelCatalog {
  text: ModelInfo[];
  live: ModelInfo[];
  defaultTextModel: string;
  defaultLiveModel: string;
  voices: VoiceOption[];
  languages: LanguageOption[];
  geminiConfigured: boolean;
  chatProviders?: { id: 'openai' | 'anthropic'; label: string; models: string[] }[];
}
