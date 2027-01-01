import { FormArray, FormControl, FormGroup, Validators, type AbstractControl, type ValidationErrors } from '@angular/forms';
import type {
  AgentConfig,
  AgentDeployment,
  AgentDetail,
  AppearanceSettings,
  ModelCatalog,
  Sensitivity,
  ThinkingLevel,
  UpdateAgent,
  UpdateConfig,
  UpdateDeployment,
  VoiceSettings,
} from '../../../shared/models';
import { HEX_PATTERN, SLUG_PATTERN } from '../../../shared/utils/format';

const text = (value = '', validators: ((c: AbstractControl) => ValidationErrors | null)[] = []) =>
  new FormControl<string>(value, { nonNullable: true, validators });
const flag = (value = false) => new FormControl<boolean>(value, { nonNullable: true });
const num = (value: number | null, validators: ((c: AbstractControl) => ValidationErrors | null)[] = []) =>
  new FormControl<number | null>(value, { validators });

/** Empty strings become null; everything is trimmed. */
const orNull = (value: string): string | null => (value.trim() ? value.trim() : null);

function requiredText(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim() ? null : { required: true };
}

function optionalUrl(control: AbstractControl<string>): ValidationErrors | null {
  const value = control.value?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? null : { url: true };
  } catch {
    return { url: true };
  }
}

function optionalHex(control: AbstractControl<string | null>): ValidationErrors | null {
  return !control.value || HEX_PATTERN.test(control.value) ? null : { hex: true };
}

// ------------------------------------------------------------------ basics

export interface LanguageOption {
  code: string;
  label: string;
}

const LANGUAGES: readonly LanguageOption[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'fil-PH', label: 'Filipino' },
];

export function languageLabel(code: string | null): string {
  if (!code) return 'Automatic (match the visitor)';
  return LANGUAGES.find((l) => l.code === code)?.label ?? new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
}

/** The language dropdown. `saved` keeps an agent's earlier choice selectable when it is not in the list. */
export function languageOptions(saved?: string | null): LanguageOption[] {
  if (saved === undefined || LANGUAGES.some((l) => l.code === saved)) return [...LANGUAGES];
  return [...LANGUAGES, { code: saved ?? '', label: languageLabel(saved) }];
}

export function createBasicsForm() {
  return new FormGroup({
    name: text('', [requiredText, Validators.maxLength(120)]),
    slug: text('', [Validators.pattern(SLUG_PATTERN), Validators.maxLength(120)]),
    language: text(LANGUAGES[0].code),
    contactName: text('', [Validators.maxLength(120)]),
    contactEmail: text('', [Validators.email, Validators.maxLength(320)]),
    description: text('', [Validators.maxLength(2000)]),
    category: text('', [Validators.maxLength(80)]),
    useCase: text('', [Validators.maxLength(2000)]),
    features: new FormControl<string[]>([], { nonNullable: true }),
    avatarUrl: text('', [optionalUrl, Validators.maxLength(1000)]),
  });
}
export type BasicsForm = ReturnType<typeof createBasicsForm>;
export type BasicsValue = ReturnType<BasicsForm['getRawValue']>;

export function basicsFromAgent(agent: AgentDetail): BasicsValue {
  return {
    name: agent.name,
    slug: agent.slug,
    language: agent.language ?? '',
    contactName: agent.contactName ?? '',
    contactEmail: agent.contactEmail ?? '',
    description: agent.description ?? '',
    category: agent.category ?? '',
    useCase: agent.useCase ?? '',
    features: [...agent.features],
    avatarUrl: agent.avatarUrl ?? '',
  };
}

export function toUpdateAgent(v: BasicsValue): UpdateAgent {
  const body: UpdateAgent = {
    name: v.name.trim(),
    language: v.language || null,
    contactName: orNull(v.contactName),
    contactEmail: orNull(v.contactEmail),
    description: orNull(v.description),
    category: orNull(v.category),
    useCase: orNull(v.useCase),
    features: v.features.map((f) => f.trim()).filter(Boolean).slice(0, 20),
    avatarUrl: orNull(v.avatarUrl),
  };
  if (v.slug.trim()) body.slug = v.slug.trim();
  return body;
}

// ------------------------------------------------------------ instructions

export interface InstructionField {
  key: InstructionKey;
  label: string;
  hint: string;
  placeholder: string;
  max: number;
  rows: number;
  input?: boolean;
}

export type InstructionKey =
  | 'systemInstructions'
  | 'personality'
  | 'responseStyle'
  | 'primaryObjective'
  | 'audience'
  | 'conversationBehavior'
  | 'greetingMessage'
  | 'fallbackResponse'
  | 'rules'
  | 'additionalInstructions';

export const INSTRUCTION_FIELDS: InstructionField[] = [
  {
    key: 'systemInstructions',
    label: 'Main instruction',
    hint: 'Who the agent is, what it helps with and how it should behave.',
    placeholder: 'You are the assistant for Acme Studio. You help visitors understand our services, pricing and process…',
    max: 20000,
    rows: 10,
  },
  {
    key: 'primaryObjective',
    label: 'Primary objective',
    hint: 'The one outcome every conversation should move towards, such as booking a call or resolving a question.',
    placeholder: 'Help visitors find the right service and book a discovery call.',
    max: 4000,
    rows: 2,
  },
  {
    key: 'audience',
    label: 'Audience',
    hint: 'Who the agent is talking to, so it can pitch its language and detail at the right level.',
    placeholder: 'Small business owners with little technical background.',
    max: 2000,
    rows: 2,
  },
  {
    key: 'personality',
    label: 'Personality',
    hint: 'Character traits that shape how replies feel.',
    placeholder: 'Warm, curious and practical. Never pushy.',
    max: 4000,
    rows: 2,
  },
  {
    key: 'responseStyle',
    label: 'Response style',
    hint: 'Length, structure and formatting of answers.',
    placeholder: 'Keep answers under 120 words. Use short bullet lists for steps.',
    max: 4000,
    rows: 2,
  },
  {
    key: 'conversationBehavior',
    label: 'Conversation behaviour',
    hint: 'How the agent manages the conversation: asking follow-up questions, handing over, wrapping up.',
    placeholder: 'Ask one clarifying question when a request is vague. Offer the contact form when you cannot help.',
    max: 4000,
    rows: 3,
  },
  {
    key: 'greetingMessage',
    label: 'Greeting',
    hint: 'The first message visitors see when they open the chat.',
    placeholder: 'Hi! I can answer questions about our services. What are you working on?',
    max: 1000,
    rows: 2,
  },
  {
    key: 'fallbackResponse',
    label: 'Fallback response',
    hint: 'Sent when the model returns nothing usable, so visitors are never left without a reply.',
    placeholder: "Sorry, I couldn't answer that just now. You can reach the team at hello@example.com.",
    max: 1000,
    rows: 2,
  },
  {
    key: 'rules',
    label: 'Rules and restrictions',
    hint: 'Hard limits: topics to avoid, claims never to make, information never to reveal.',
    placeholder: "Never quote prices that aren't in the knowledge base. Don't give legal or medical advice.",
    max: 8000,
    rows: 4,
  },
  {
    key: 'additionalInstructions',
    label: 'Additional instructions',
    hint: 'Anything else the agent should know that does not fit above.',
    placeholder: 'Office hours are 9:00 to 17:00 Manila time.',
    max: 8000,
    rows: 3,
  },
];

export function createInstructionsForm() {
  const controls = {} as Record<InstructionKey, FormControl<string>>;
  for (const field of INSTRUCTION_FIELDS) {
    const validators = [Validators.maxLength(field.max)];
    if (field.key === 'systemInstructions') validators.push(requiredText);
    controls[field.key] = text('', validators);
  }
  return new FormGroup(controls);
}
export type InstructionsForm = ReturnType<typeof createInstructionsForm>;
export type InstructionsValue = Record<InstructionKey, string>;

export function instructionsFromConfig(config: AgentConfig): InstructionsValue {
  const value = {} as InstructionsValue;
  for (const field of INSTRUCTION_FIELDS) value[field.key] = config[field.key] ?? '';
  return value;
}

export function toInstructionsPayload(v: InstructionsValue): UpdateConfig {
  const body: UpdateConfig = { systemInstructions: v.systemInstructions };
  for (const field of INSTRUCTION_FIELDS) {
    if (field.key !== 'systemInstructions') body[field.key] = orNull(v[field.key]);
  }
  return body;
}

// ------------------------------------------------------------- personality

/** Tone presets. The API expands each into a fuller description in the prompt. */
export const TONE_PRESETS = [
  { value: 'Professional', description: 'Polite, precise, and calm.' },
  { value: 'Friendly', description: 'Warm and conversational.' },
  { value: 'Casual', description: 'Relaxed, like chatting with a friend.' },
] as const;

/** A preset value, 'custom' for free text, or '' when no tone is set. */
export type ToneChoice = (typeof TONE_PRESETS)[number]['value'] | 'custom' | '';

export function createPersonalityForm() {
  return new FormGroup({
    voiceName: text('Zephyr'),
    tone: new FormControl<ToneChoice>('Professional', { nonNullable: true }),
    customTone: text('', [Validators.maxLength(120)]),
    emotionAware: flag(false),
  });
}
export type PersonalityForm = ReturnType<typeof createPersonalityForm>;
export type PersonalityValue = ReturnType<PersonalityForm['getRawValue']>;

export function personalityFromConfig(config: AgentConfig): PersonalityValue {
  const tone = config.tone?.trim() ?? '';
  const preset = TONE_PRESETS.find((p) => p.value.toLowerCase() === tone.toLowerCase());
  return {
    voiceName: config.voice.voiceName,
    tone: preset ? preset.value : tone ? 'custom' : '',
    customTone: preset ? '' : tone,
    emotionAware: config.voice.emotionAware,
  };
}

export function toPersonalityPayload(v: PersonalityValue): UpdateConfig & { voice: Partial<VoiceSettings> } {
  return {
    tone: v.tone === 'custom' ? orNull(v.customTone) : v.tone || null,
    voice: { voiceName: v.voiceName, emotionAware: v.emotionAware },
  };
}

// ------------------------------------------------------------------- model

export function createModelForm() {
  return new FormGroup({
    model: text('', [Validators.required]),
    thinkingLevel: new FormControl<ThinkingLevel | null>(null),
    temperature: num(null, [Validators.min(0), Validators.max(2)]),
    maxOutputTokens: num(null, [Validators.min(64), Validators.max(65536)]),
    historyLimit: new FormControl<number>(20, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(100)],
    }),
  });
}
export type ModelForm = ReturnType<typeof createModelForm>;
export type ModelValue = ReturnType<ModelForm['getRawValue']>;

export function modelFromConfig(config: AgentConfig): ModelValue {
  return {
    model: config.model,
    thinkingLevel: config.thinkingLevel,
    temperature: config.temperature,
    maxOutputTokens: config.maxOutputTokens,
    historyLimit: config.historyLimit,
  };
}

export function toModelPayload(v: ModelValue, catalog: ModelCatalog | null): UpdateConfig {
  const info = catalog?.text.find((m) => m.id === v.model);
  const thinking = v.thinkingLevel && (!info || info.thinkingLevels.includes(v.thinkingLevel)) ? v.thinkingLevel : null;
  return {
    model: v.model,
    thinkingLevel: thinking,
    temperature: info && !info.supportsSampling ? null : v.temperature,
    maxOutputTokens: v.maxOutputTokens ? Math.round(v.maxOutputTokens) : null,
    historyLimit: Math.round(v.historyLimit),
  };
}

// ------------------------------------------------------------------- voice

export function createVoiceForm() {
  return new FormGroup({
    enabled: flag(false),
    liveModel: text(''),
    speakGreeting: flag(true),
    greetingText: text('', [Validators.maxLength(500)]),
    allowInterruptions: flag(true),
    startSensitivity: new FormControl<Sensitivity>('DEFAULT', { nonNullable: true }),
    endSensitivity: new FormControl<Sensitivity>('DEFAULT', { nonNullable: true }),
    silenceDurationMs: num(null, [Validators.min(200), Validators.max(3000)]),
    maxSessionMinutes: new FormControl<number>(5, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(15)],
    }),
    showTranscript: flag(true),
    voiceInstructions: text('', [Validators.maxLength(2000)]),
  });
}
export type VoiceForm = ReturnType<typeof createVoiceForm>;
export type VoiceValue = ReturnType<VoiceForm['getRawValue']>;

export function voiceFromSettings(v: VoiceSettings): VoiceValue {
  return {
    enabled: v.enabled,
    liveModel: v.liveModel,
    speakGreeting: v.speakGreeting,
    greetingText: v.greetingText ?? '',
    allowInterruptions: v.allowInterruptions,
    startSensitivity: v.startSensitivity,
    endSensitivity: v.endSensitivity,
    silenceDurationMs: v.silenceDurationMs,
    maxSessionMinutes: v.maxSessionMinutes,
    showTranscript: v.showTranscript,
    voiceInstructions: v.voiceInstructions ?? '',
  };
}

export function defaultVoiceValue(catalog: ModelCatalog | null): VoiceValue {
  return { ...createVoiceForm().getRawValue(), liveModel: catalog?.defaultLiveModel ?? '' };
}

export function toVoicePayload(v: VoiceValue): Partial<VoiceSettings> {
  const body: Partial<VoiceSettings> = {
    enabled: v.enabled,
    speakGreeting: v.speakGreeting,
    greetingText: orNull(v.greetingText),
    allowInterruptions: v.allowInterruptions,
    startSensitivity: v.startSensitivity,
    endSensitivity: v.endSensitivity,
    silenceDurationMs: v.silenceDurationMs ? Math.round(v.silenceDurationMs) : null,
    maxSessionMinutes: Math.round(v.maxSessionMinutes),
    showTranscript: v.showTranscript,
    voiceInstructions: orNull(v.voiceInstructions),
  };
  if (v.liveModel) body.liveModel = v.liveModel;
  return body;
}

// -------------------------------------------------------------- appearance

export const SUGGESTED_QUESTION_SLOTS = 3;

export function createAppearanceForm() {
  return new FormGroup({
    displayName: text('', [Validators.maxLength(120)]),
    primaryColor: text('#2f6fe0', [Validators.required, Validators.pattern(HEX_PATTERN)]),
    secondaryColor: text('#3cc6a0', [Validators.required, Validators.pattern(HEX_PATTERN)]),
    theme: new FormControl<AppearanceSettings['theme']>('light', { nonNullable: true }),
    background: new FormControl<string | null>(null, { validators: [optionalHex] }),
    bubbleStyle: new FormControl<AppearanceSettings['bubbleStyle']>('rounded', { nonNullable: true }),
    position: new FormControl<AppearanceSettings['position']>('bottom-right', { nonNullable: true }),
    size: new FormControl<AppearanceSettings['size']>('standard', { nonNullable: true }),
    launcherLabel: text('', [Validators.maxLength(40)]),
    welcomeMessage: text('', [Validators.maxLength(200)]),
    showBranding: flag(true),
    brandingText: text('', [Validators.maxLength(60)]),
    orbStyle: new FormControl<AppearanceSettings['orbStyle']>('aurora', { nonNullable: true }),
    /** Always three boxes; empty ones are dropped on save. */
    suggestedQuestions: new FormArray(
      Array.from({ length: SUGGESTED_QUESTION_SLOTS }, () => text('', [Validators.maxLength(80)])),
    ),
  });
}
export type AppearanceForm = ReturnType<typeof createAppearanceForm>;
export type AppearanceValue = ReturnType<AppearanceForm['getRawValue']>;

export function appearanceFromSettings(a: AppearanceSettings): AppearanceValue {
  return {
    displayName: a.displayName ?? '',
    primaryColor: a.primaryColor,
    secondaryColor: a.secondaryColor,
    theme: a.theme,
    background: a.background,
    bubbleStyle: a.bubbleStyle,
    position: a.position,
    size: a.size,
    launcherLabel: a.launcherLabel ?? '',
    welcomeMessage: a.welcomeMessage ?? '',
    showBranding: a.showBranding,
    brandingText: a.brandingText ?? '',
    orbStyle: a.orbStyle,
    suggestedQuestions: Array.from(
      { length: SUGGESTED_QUESTION_SLOTS },
      (_, i) => a.suggestedQuestions?.[i] ?? '',
    ),
  };
}

export function toAppearancePayload(v: AppearanceValue): Partial<AppearanceSettings> {
  return {
    displayName: orNull(v.displayName),
    primaryColor: v.primaryColor.toLowerCase(),
    secondaryColor: v.secondaryColor.toLowerCase(),
    theme: v.theme,
    background: v.background ? v.background.toLowerCase() : null,
    bubbleStyle: v.bubbleStyle,
    position: v.position,
    size: v.size,
    launcherLabel: orNull(v.launcherLabel),
    welcomeMessage: orNull(v.welcomeMessage),
    showBranding: v.showBranding,
    brandingText: orNull(v.brandingText),
    orbStyle: v.orbStyle,
    suggestedQuestions: v.suggestedQuestions.map((q) => q.trim()).filter(Boolean),
  };
}

// -------------------------------------------------------------- deployment

export function createDeploymentForm() {
  return new FormGroup({
    isPublic: flag(false),
    portfolioEnabled: flag(false),
    portfolioFeatured: flag(false),
    embedEnabled: flag(false),
    orbEnabled: flag(false),
    allowAllDomains: flag(false),
    allowedDomains: new FormControl<string[]>([], { nonNullable: true }),
    maxMessagesPerConversation: num(null, [Validators.min(2), Validators.max(500)]),
    portfolioCtaLabel: text('', [Validators.maxLength(40)]),
  });
}
export type DeploymentForm = ReturnType<typeof createDeploymentForm>;
export type DeploymentValue = ReturnType<DeploymentForm['getRawValue']>;

export function deploymentFromAgent(d: AgentDeployment): DeploymentValue {
  return {
    isPublic: d.isPublic,
    portfolioEnabled: d.portfolioEnabled,
    portfolioFeatured: d.portfolioFeatured,
    embedEnabled: d.embedEnabled,
    orbEnabled: d.orbEnabled,
    allowAllDomains: d.allowAllDomains,
    allowedDomains: [...d.allowedDomains],
    maxMessagesPerConversation: d.settings.maxMessagesPerConversation,
    portfolioCtaLabel: d.settings.portfolioCtaLabel ?? '',
  };
}

export function toDeploymentPayload(v: DeploymentValue): UpdateDeployment {
  return {
    isPublic: v.isPublic,
    portfolioEnabled: v.portfolioEnabled,
    portfolioFeatured: v.isPublic && v.portfolioEnabled && v.portfolioFeatured,
    embedEnabled: v.embedEnabled,
    orbEnabled: v.orbEnabled,
    allowAllDomains: v.allowAllDomains,
    allowedDomains: v.allowedDomains,
    settings: {
      maxMessagesPerConversation: v.maxMessagesPerConversation ? Math.round(v.maxMessagesPerConversation) : null,
      portfolioCtaLabel: orNull(v.portfolioCtaLabel),
    },
  };
}

/** Field-level error text for the common validators. */
export function fieldError(control: AbstractControl | null, label: string): string | null {
  if (!control || !control.errors || !(control.touched || control.dirty)) return null;
  const e = control.errors;
  if (e['required']) return `${label} is required.`;
  if (e['maxlength']) return `${label} must be ${e['maxlength'].requiredLength} characters or fewer.`;
  if (e['min']) return `${label} must be at least ${e['min'].min}.`;
  if (e['max']) return `${label} must be at most ${e['max'].max}.`;
  if (e['pattern'] && label.toLowerCase().includes('slug')) return 'Use lowercase letters, numbers and single dashes.';
  if (e['pattern'] || e['hex']) return `${label} must be a hex colour such as #2F6FE0.`;
  if (e['email']) return `${label} must be a valid email address.`;
  if (e['url']) return `${label} must be a full http(s) URL.`;
  return `${label} is not valid.`;
}
