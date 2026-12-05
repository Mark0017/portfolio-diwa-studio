import type {
  ConversationSource,
  DeploymentTarget,
  KnowledgeStatus,
  KnowledgeType,
  RetrievalMode,
  TargetStatus,
  ThinkingLevel,
} from '../models';

export type Tone = 'live' | 'idle' | 'warn' | 'danger' | 'info';

export const TARGETS: DeploymentTarget[] = ['portfolio', 'embed', 'orb'];

export const TARGET_LABELS: Record<DeploymentTarget, string> = {
  portfolio: 'Portfolio',
  embed: 'Chat widget',
  orb: 'Voice orb',
};

export const TARGET_ICONS: Record<DeploymentTarget, string> = {
  portfolio: 'bi-window-sidebar',
  embed: 'bi-chat-dots',
  orb: 'bi-soundwave',
};

export interface TargetStatusInfo {
  label: string;
  explanation: string;
  tone: Tone;
}

/** Plain-language meaning of each computed deployment status. */
export const TARGET_STATUS: Record<TargetStatus, TargetStatusInfo> = {
  live: { label: 'Live', explanation: 'Live: visitors can use the agent here now.', tone: 'live' },
  'agent-inactive': {
    label: 'Agent inactive',
    explanation: 'Not live: the agent is inactive. Activate it to go live.',
    tone: 'idle',
  },
  'not-public': {
    label: 'Private',
    explanation: 'Not live: public access is turned off in Deployment.',
    tone: 'idle',
  },
  disabled: { label: 'Off', explanation: 'Not live: this channel is turned off.', tone: 'idle' },
  'no-domains': {
    label: 'No domains',
    explanation: 'Not live: add at least one allowed domain or allow all domains.',
    tone: 'warn',
  },
  'voice-disabled': {
    label: 'Voice off',
    explanation: 'Not live: voice is turned off for this agent. Enable it in the Voice tab.',
    tone: 'warn',
  },
};

export const SOURCE_LABELS: Record<ConversationSource, string> = {
  PORTFOLIO: 'Portfolio',
  EMBED: 'Chat widget',
  EMBED_ORB: 'Voice orb',
  PLAYGROUND: 'Playground',
};

export const SOURCE_ORDER: ConversationSource[] = ['PORTFOLIO', 'EMBED', 'EMBED_ORB', 'PLAYGROUND'];

/** Categorical chart colours, validated for colour-vision deficiency as an adjacent set. */
export const SOURCE_COLORS: Record<ConversationSource, string> = {
  PORTFOLIO: '#2f6fe0',
  EMBED: '#1fa883',
  EMBED_ORB: '#e8962a',
  PLAYGROUND: '#c4479a',
};

export const KNOWLEDGE_STATUS: Record<KnowledgeStatus, { label: string; tone: Tone; icon: string }> = {
  PENDING: { label: 'Pending', tone: 'info', icon: 'bi-hourglass-split' },
  PROCESSING: { label: 'Processing', tone: 'info', icon: 'bi-arrow-repeat' },
  READY: { label: 'Ready', tone: 'live', icon: 'bi-check-circle' },
  FAILED: { label: 'Failed', tone: 'danger', icon: 'bi-exclamation-octagon' },
};

export const KNOWLEDGE_TYPE: Record<KnowledgeType, { label: string; icon: string }> = {
  TEXT: { label: 'Text', icon: 'bi-file-earmark-text' },
  FAQ: { label: 'FAQ', icon: 'bi-patch-question' },
  FILE: { label: 'File', icon: 'bi-file-earmark-arrow-up' },
  URL: { label: 'Web page', icon: 'bi-globe2' },
};

export const RETRIEVAL_MODE: Record<RetrievalMode, { label: string; explanation: string }> = {
  none: { label: 'No knowledge', explanation: 'No ready, enabled knowledge source was available.' },
  full: {
    label: 'Full knowledge',
    explanation: 'The knowledge base is small, so all of it is sent with every question.',
  },
  semantic: { label: 'Semantic search', explanation: 'Passages were matched by meaning using embeddings.' },
  keyword: {
    label: 'Keyword search',
    explanation: 'Passages were matched by keywords (embeddings were unavailable or found nothing).',
  },
};

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  MINIMAL: 'Minimal',
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  XHIGH: 'Extra high',
};

export const SENSITIVITY_LABELS = { DEFAULT: 'Model default', LOW: 'Low', HIGH: 'High' } as const;

export function activityIcon(action: string): string {
  if (action.startsWith('agent.created')) return 'bi-plus-circle';
  if (action.startsWith('agent.deleted')) return 'bi-trash3';
  if (action.startsWith('agent.activated')) return 'bi-play-circle';
  if (action.startsWith('agent.deactivated')) return 'bi-pause-circle';
  if (action.startsWith('agent.duplicated')) return 'bi-copy';
  if (action.startsWith('agent.deployment')) return 'bi-broadcast';
  if (action.startsWith('agent.avatar')) return 'bi-person-bounding-box';
  if (action.startsWith('agent')) return 'bi-sliders';
  if (action.startsWith('knowledge')) return 'bi-journal-text';
  if (action.startsWith('contact')) return 'bi-envelope';
  return 'bi-dot';
}
