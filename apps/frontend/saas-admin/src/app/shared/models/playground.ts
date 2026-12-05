import type { RetrievalMode } from './knowledge';

export interface StreamUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

/** Payload of the SSE `done` event. */
export interface StreamDone {
  type: 'done';
  conversationId: string;
  messageId: string;
  text: string;
  fallback: boolean;
  usage: StreamUsage;
  model: string;
  knowledge: { mode: RetrievalMode; sources: { name: string; score: number | null }[] };
  latencyMs: number;
}

export type StreamEvent =
  | { type: 'start'; conversationId: string }
  | { type: 'delta'; text: string }
  | { type: 'error'; code: string; message: string }
  | StreamDone;
