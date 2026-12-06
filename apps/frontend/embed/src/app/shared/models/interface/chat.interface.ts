export type ChatRole = 'user' | 'assistant';

/**
 * pending   — request sent, no text yet (typing indicator)
 * streaming — deltas arriving
 * done      — finished normally
 * stopped   — the visitor pressed Stop
 * error     — failed; `error` explains why
 */
export type ChatMessageStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error';

export type ChatErrorKind =
  | 'network'
  | 'rate-limit'
  | 'conversation-limit'
  | 'unavailable'
  | 'session'
  | 'too-long'
  | 'interrupted'
  | 'server';

export interface ChatErrorInfo {
  kind: ChatErrorKind;
  message: string;
  retryable: boolean;
  code?: string;
}

/** A rendered message. The greeting is UI-only and never stored as one. */
export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  status: ChatMessageStatus;
  createdAt: number;
  /** Spoken in a voice conversation (shown with a mic mark). */
  voice?: boolean;
  /** Live caption of the visitor's speech, replaced by the accurate transcript when they stop. */
  preview?: boolean;
  /** The reply was cut short by an upstream failure after partial output. */
  partial?: boolean;
  error?: ChatErrorInfo;
}

/** JSON error body returned by the API. */
export interface ApiErrorBody {
  statusCode?: number;
  message?: string | string[];
  code?: string;
}

// --- Server-Sent Events from POST /public/chat/stream (contract §3) ---

export interface ChatStartEvent {
  type: 'start';
  conversationId: string;
}

export interface ChatDeltaEvent {
  type: 'delta';
  text: string;
}

export interface ChatErrorEvent {
  type: 'error';
  code: string;
  message: string;
}

export interface ChatDoneEvent {
  type: 'done';
  conversationId: string;
  messageId: string;
  text: string;
  fallback: boolean;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  model: string;
  knowledge: { mode: string; sources: { name: string; score: number | null }[] };
  latencyMs: number;
}

export type ChatStreamEvent = ChatStartEvent | ChatDeltaEvent | ChatErrorEvent | ChatDoneEvent;

/** What survives a host page reload (sessionStorage, keyed by agent). */
export interface PersistedConversation {
  version: 1;
  conversationId: string | null;
  messages: ChatMessage[];
  updatedAt: number;
}

export type ConnectionState = 'online' | 'connecting' | 'offline';
