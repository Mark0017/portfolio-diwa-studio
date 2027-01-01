import type { ChatMessage } from '../models/interface/chat.interface';
import type { TranscriptEntry } from '../models/interface/voice.interface';

/**
 * The live voice turns, plus what the visitor is saying right now as a provisional bubble.
 * The caption gives way to Gemini's transcript once the visitor stops talking.
 */
export function withCaption(turns: ChatMessage[], caption: string): ChatMessage[] {
  if (!caption) return turns;
  return [...turns, { id: 'live-caption', role: 'user', text: caption, status: 'streaming', createdAt: 0, voice: true, preview: true }];
}

/** What the button at the end of the message box does. */
export type ComposerAction = 'stop' | 'send' | 'mic';

export function composerAction(state: {
  sending: boolean;
  hasText: boolean;
  voiceAvailable: boolean;
  voiceActive: boolean;
}): ComposerAction {
  if (state.sending) return 'stop';
  if (state.hasText) return 'send';
  return state.voiceAvailable && !state.voiceActive ? 'mic' : 'send';
}

/** Text in the launcher pill: the admin's label, else "Talk to …" (voice) or "Chat with …". */
export function launcherLabel(custom: string | null, name: string, voiceEnabled: boolean): string {
  return custom?.trim() || `${voiceEnabled ? 'Talk to' : 'Chat with'} ${name}`;
}

/** Turns still shown as live: the unfinished one and whatever was typed or said after it. */
export function liveEntries(entries: readonly TranscriptEntry[]): TranscriptEntry[] {
  const at = entries.findIndex((e) => !e.final);
  return at < 0 ? [] : entries.slice(at);
}

/**
 * Voice turns ready to be added to the chat thread, in order: finished turns not committed yet up
 * to the first unfinished one, or all of them once the conversation has ended. Turns without
 * words are skipped.
 */
export function turnsToCommit(
  entries: readonly TranscriptEntry[],
  committed: ReadonlySet<number>,
  ended: boolean,
): TranscriptEntry[] {
  const ready = ended ? entries : entries.slice(0, entries.length - liveEntries(entries).length);
  return ready.filter((e) => !committed.has(e.id) && !!e.text.trim());
}

/** Expiry (ms since epoch) of a session JWT, or null when it cannot be read. */
export function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}
