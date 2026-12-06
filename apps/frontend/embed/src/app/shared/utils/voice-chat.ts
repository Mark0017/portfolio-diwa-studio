import type { TranscriptEntry } from '../models/interface/voice.interface';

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

/**
 * Voice turns ready to be added to the chat thread: finished turns not committed yet, plus
 * unfinished ones once the conversation has ended. Turns without words are skipped.
 */
export function turnsToCommit(
  entries: readonly TranscriptEntry[],
  committed: ReadonlySet<number>,
  ended: boolean,
): TranscriptEntry[] {
  return entries.filter((e) => !committed.has(e.id) && !!e.text.trim() && (e.final || ended));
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
