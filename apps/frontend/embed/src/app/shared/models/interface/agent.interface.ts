/** Deployment targets a visitor session can be issued for. */
export type DeploymentTarget = 'portfolio' | 'embed' | 'orb';

export type WidgetTheme = 'light' | 'dark' | 'auto';
export type BubbleStyle = 'rounded' | 'soft' | 'square';
export type WidgetPosition = 'bottom-right' | 'bottom-left';
export type WidgetSize = 'compact' | 'standard' | 'large';
export type OrbStyle = 'aurora' | 'pulse' | 'minimal';

/** Per-agent look and feel, configured in the admin (`config.appearance`). */
export interface AppearanceSettings {
  displayName: string | null;
  /** #hex */
  primaryColor: string;
  /** #hex */
  secondaryColor: string;
  theme: WidgetTheme;
  /** Panel background (#hex) or null for the theme default. */
  background: string | null;
  bubbleStyle: BubbleStyle;
  position: WidgetPosition;
  size: WidgetSize;
  launcherLabel: string | null;
  /** Short line under the agent name in the widget header. */
  welcomeMessage: string | null;
  showBranding: boolean;
  brandingText: string | null;
  orbStyle: OrbStyle;
  /** Up to three questions offered as chips before the conversation starts. */
  suggestedQuestions: string[];
}

export interface PublicAgentVoice {
  enabled: boolean;
  showTranscript: boolean;
  speakGreeting: boolean;
  maxSessionMinutes: number;
}

export interface AgentLimits {
  maxMessageChars: number;
  maxMessagesPerConversation: number;
}

/** `GET /public/session/agent` — the only agent data public clients receive. */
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
  limits: AgentLimits;
  updatedAt: string;
}

/** `POST /public/agents/:agentId/session` (called by the loader on the host page). */
export interface SessionResponse {
  token: string;
  expiresAt: string;
  sessionId: string;
  agent: PublicAgent;
}
