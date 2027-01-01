export type ConversationSource = 'PORTFOLIO' | 'EMBED' | 'EMBED_ORB' | 'PLAYGROUND';
export type ConversationChannel = 'TEXT' | 'VOICE';

export interface ConversationAgentRef {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface ConversationListItem {
  id: string;
  agent: ConversationAgentRef;
  source: ConversationSource;
  channel: ConversationChannel;
  origin: string | null;
  messageCount: number;
  preview: string | null;
  lastMessageAt: string;
  createdAt: string;
}

export interface ConversationQuery {
  agentId?: string;
  source?: ConversationSource | '';
  channel?: ConversationChannel | '';
  page?: number;
  pageSize?: number;
}

/** Metadata recorded on assistant messages by the runtime (all optional). */
export interface MessageMetadata {
  model?: string;
  fallback?: boolean;
  errorCode?: string | null;
  partial?: boolean;
  interrupted?: boolean;
  knowledgeMode?: string;
  knowledgeSources?: string[];
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  latencyMs?: number;
  /** What the agent did in the owner's apps while writing this reply. */
  actions?: { name: string; ok: boolean }[];
  [key: string]: unknown;
}

export interface ConversationMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  metadata: MessageMetadata | null;
  createdAt: string;
}

export interface ConversationDetail {
  id: string;
  agent: ConversationAgentRef;
  source: ConversationSource;
  channel: ConversationChannel;
  origin: string | null;
  userAgent: string | null;
  messageCount: number;
  createdAt: string;
  lastMessageAt: string;
  messages: ConversationMessage[];
  usage: { totalTokens: number; audioSeconds: number };
}
