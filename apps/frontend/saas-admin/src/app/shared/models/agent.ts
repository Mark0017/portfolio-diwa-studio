import type { ModelInfo, ThinkingLevel } from './model-catalog';

export type AgentStatus = 'ACTIVE' | 'INACTIVE';
export type TargetStatus = 'live' | 'agent-inactive' | 'not-public' | 'disabled' | 'no-domains' | 'voice-disabled';
export type DeploymentTarget = 'portfolio' | 'embed' | 'orb';
export type AgentSort = 'updatedAt' | 'createdAt' | 'name';
export type Sensitivity = 'DEFAULT' | 'LOW' | 'HIGH';

export interface AgentSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatarUrl: string | null;
  category: string | null;
  status: AgentStatus;
  model: string | null;
  voiceEnabled: boolean;
  primaryColor: string | null;
  deployment: { isPublic: boolean; portfolio: TargetStatus; embed: TargetStatus; orb: TargetStatus };
  counts: { knowledgeSources: number; conversations: number };
  createdAt: string;
  updatedAt: string;
}

export interface AgentListQuery {
  search?: string;
  status?: AgentStatus | '';
  category?: string;
  page?: number;
  pageSize?: number;
  sort?: AgentSort;
}

export interface VoiceSettings {
  enabled: boolean;
  liveModel: string;
  voiceName: string;
  speakGreeting: boolean;
  greetingText: string | null;
  allowInterruptions: boolean;
  startSensitivity: Sensitivity;
  endSensitivity: Sensitivity;
  silenceDurationMs: number | null;
  maxSessionMinutes: number;
  showTranscript: boolean;
  voiceInstructions: string | null;
  emotionAware: boolean;
}

export interface AppearanceSettings {
  displayName: string | null;
  primaryColor: string;
  secondaryColor: string;
  theme: 'light' | 'dark' | 'auto';
  background: string | null;
  bubbleStyle: 'rounded' | 'soft' | 'square';
  position: 'bottom-right' | 'bottom-left';
  size: 'compact' | 'standard' | 'large';
  launcherLabel: string | null;
  welcomeMessage: string | null;
  showBranding: boolean;
  brandingText: string | null;
  orbStyle: 'aurora' | 'pulse' | 'minimal';
  /** Up to three tap-to-ask questions shown on the widget's welcome screen. */
  suggestedQuestions: string[];
}

export interface UpdateAgent {
  name?: string;
  slug?: string;
  description?: string | null;
  avatarUrl?: string | null;
  category?: string | null;
  useCase?: string | null;
  features?: string[];
  /** Language code such as "en-US"; null matches the visitor. */
  language?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  status?: AgentStatus;
}

export interface UpdateConfig {
  systemInstructions?: string;
  personality?: string | null;
  tone?: string | null;
  responseStyle?: string | null;
  primaryObjective?: string | null;
  audience?: string | null;
  conversationBehavior?: string | null;
  greetingMessage?: string | null;
  fallbackResponse?: string | null;
  rules?: string | null;
  additionalInstructions?: string | null;
  model?: string;
  thinkingLevel?: ThinkingLevel | null;
  temperature?: number | null;
  maxOutputTokens?: number | null;
  historyLimit?: number;
  voice?: Partial<VoiceSettings>;
  appearance?: Partial<AppearanceSettings>;
}

export interface DeploymentSettings {
  maxMessagesPerConversation: number | null;
  portfolioCtaLabel: string | null;
}

export interface UpdateDeployment {
  isPublic?: boolean;
  portfolioEnabled?: boolean;
  portfolioFeatured?: boolean;
  embedEnabled?: boolean;
  orbEnabled?: boolean;
  allowAllDomains?: boolean;
  allowedDomains?: string[];
  settings?: Partial<DeploymentSettings>;
}

export interface CreateAgent extends UpdateAgent {
  name: string;
  config?: UpdateConfig;
  deployment?: UpdateDeployment;
}

export interface AgentConfig {
  systemInstructions: string;
  personality: string | null;
  tone: string | null;
  responseStyle: string | null;
  primaryObjective: string | null;
  audience: string | null;
  conversationBehavior: string | null;
  greetingMessage: string | null;
  fallbackResponse: string | null;
  rules: string | null;
  additionalInstructions: string | null;
  model: string;
  thinkingLevel: ThinkingLevel | null;
  temperature: number | null;
  maxOutputTokens: number | null;
  historyLimit: number;
  voice: VoiceSettings;
  appearance: AppearanceSettings;
  updatedAt: string;
}

export interface AgentDeployment {
  isPublic: boolean;
  portfolioEnabled: boolean;
  portfolioFeatured: boolean;
  embedEnabled: boolean;
  orbEnabled: boolean;
  allowAllDomains: boolean;
  allowedDomains: string[];
  settings: DeploymentSettings;
  updatedAt: string;
}

export interface InstallInfo {
  apiUrl: string;
  embedScriptUrl: string;
  orbScriptUrl: string;
  embedSnippet: string;
  orbSnippet: string;
  embedPreviewUrl: string;
  orbPreviewUrl: string;
}

export interface AgentModelKey {
  channel: 'TEXT' | 'VOICE';
  provider: 'openai' | 'anthropic' | 'google';
  model: string | null;
}

export interface AgentDetail {
  modelKeys: AgentModelKey[];
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatarUrl: string | null;
  category: string | null;
  useCase: string | null;
  features: string[];
  language: string | null;
  contactName: string | null;
  contactEmail: string | null;
  status: AgentStatus;
  createdAt: string;
  updatedAt: string;
  config: AgentConfig;
  deployment: AgentDeployment;
  modelInfo: ModelInfo | null;
  modelAllowed: boolean;
  targets: Record<DeploymentTarget, TargetStatus>;
  stats: { knowledgeSources: number; knowledgeReady: number; conversations: number; messages: number };
  install: InstallInfo;
}
