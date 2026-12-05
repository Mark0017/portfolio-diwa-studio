/** Public agent data, mirroring docs/api-contract.md §2 (`PublicAgent`). */

export type OrbStyle = 'aurora' | 'pulse' | 'minimal';
export type ThemeMode = 'light' | 'dark' | 'auto';
export type WidgetPosition = 'bottom-right' | 'bottom-left';
export type DeploymentTarget = 'portfolio' | 'embed' | 'orb';

export interface AppearanceSettings {
  displayName: string | null;
  primaryColor: string;
  secondaryColor: string;
  theme: ThemeMode;
  background: string | null;
  bubbleStyle: 'rounded' | 'soft' | 'square';
  position: WidgetPosition;
  size: 'compact' | 'standard' | 'large';
  launcherLabel: string | null;
  welcomeMessage: string | null;
  showBranding: boolean;
  brandingText: string | null;
  orbStyle: OrbStyle;
}

export interface PublicAgentVoice {
  enabled: boolean;
  showTranscript: boolean;
  speakGreeting: boolean;
  maxSessionMinutes: number;
}

export interface PublicAgent {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  avatarUrl: string | null;
  category: string | null;
  greeting: string | null;
  appearance: AppearanceSettings;
  voice: PublicAgentVoice;
  deployment: DeploymentTarget;
  limits: { maxMessageChars: number; maxMessagesPerConversation: number };
  updatedAt: string;
}

/** JSON error body returned by the API. */
export interface ApiErrorBody {
  statusCode: number;
  message: string | string[];
  code?: string;
}

/** Normalised API failure used by the pages. `status` 0 means the API could not be reached. */
export interface ApiFailure {
  status: number;
  code: string | null;
  message: string;
}

/** Appearance after defaults and validation, ready for rendering. */
export interface OrbAppearance {
  displayName: string;
  primary: string;
  secondary: string;
  orbStyle: OrbStyle;
  theme: 'light' | 'dark';
  position: WidgetPosition;
  launcherLabel: string | null;
  welcomeMessage: string | null;
  showBranding: boolean;
  brandingText: string;
}
