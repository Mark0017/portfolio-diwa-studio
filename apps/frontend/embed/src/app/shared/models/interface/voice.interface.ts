/** Voice WebSocket protocol (docs/api-contract.md §4) and client-side voice state. */

/** Connection lifecycle of the voice client. */
export type VoicePhase = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';

/**
 * What the orb and the labels show. `connecting` is transient and rendered like `processing`.
 * - listening: connected, waiting for / hearing the visitor
 * - processing: the visitor stopped talking (or a tool runs) and no reply audio has arrived yet
 * - speaking: reply audio is scheduled or playing
 */
export type VoiceState = 'idle' | 'connecting' | 'listening' | 'processing' | 'speaking' | 'error' | 'disconnected';

export type TranscriptRole = 'user' | 'assistant';

export interface TranscriptEntry {
  id: number;
  role: TranscriptRole;
  text: string;
  /** No more text will be appended (turn finished or interrupted). */
  final: boolean;
  interrupted: boolean;
  /** The visitor typed it during the call instead of saying it. */
  typed?: boolean;
}

/** First message on the socket: visitor session token, or owner playground credentials. */
/** `conversationId`: the chat thread's conversation, which the voice session continues. */
export type VoiceStartAuth = { token: string; conversationId?: string } | { adminToken: string; agentId: string };

export interface VoiceReadyMessage {
  type: 'ready';
  conversationId: string;
  agent: { id: string; name: string };
  audio: { inputSampleRate: number; outputSampleRate: number; encoding: 'pcm16le'; channels: number };
  maxSessionSeconds: number;
  showTranscript: boolean;
}

export type VoiceServerMessage =
  | VoiceReadyMessage
  | { type: 'transcript'; role: TranscriptRole; text: string }
  | { type: 'interrupted' }
  | { type: 'turn-complete' }
  | { type: 'tool'; name: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'closed'; reason: string }
  | { type: 'pong' };

/**
 * A problem shown to the visitor. `ended` issues are normal endings (time limit, expired
 * session, lost connection) and render as "Disconnected"; `error` issues render the error look.
 */
export interface VoiceIssue {
  code: string;
  kind: 'error' | 'ended';
  title: string;
  detail: string;
}

/** Amplitude levels (0–1) read by the orb every animation frame. */
export interface AudioLevels {
  input: number;
  output: number;
}
