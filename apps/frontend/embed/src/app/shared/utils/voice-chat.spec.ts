import type { TranscriptEntry } from '../models/interface/voice.interface';
import type { ChatMessage } from '../models/interface/chat.interface';
import { composerAction, launcherLabel, liveEntries, tokenExpiry, turnsToCommit, withCaption } from './voice-chat';

describe('withCaption', () => {
  const turn: ChatMessage = { id: 'live-1', role: 'assistant', text: 'Hi!', status: 'streaming', createdAt: 0, voice: true };

  it('leaves the live turns alone when nothing is being heard', () => {
    expect(withCaption([turn], '')).toEqual([turn]);
  });

  it("adds the visitor's live caption as a provisional bubble after the live turns", () => {
    const result = withCaption([turn], 'can you tell me');
    expect(result).toHaveLength(2);
    expect(result[1]).toMatchObject({ role: 'user', text: 'can you tell me', voice: true, preview: true });
  });
});

const entry = (id: number, text: string, final: boolean): TranscriptEntry => ({
  id,
  role: id % 2 ? 'user' : 'assistant',
  text,
  final,
  interrupted: false,
});

describe('composerAction', () => {
  const idle = { sending: false, hasText: false, voiceAvailable: true, voiceActive: false };

  it('offers the mic when the box is empty and the agent has voice', () => {
    expect(composerAction(idle)).toBe('mic');
  });

  it('switches to send as soon as there is text', () => {
    expect(composerAction({ ...idle, hasText: true })).toBe('send');
  });

  it('offers send, not the mic, when the agent has no voice', () => {
    expect(composerAction({ ...idle, voiceAvailable: false })).toBe('send');
  });

  it('does not offer the mic again while a voice conversation is on', () => {
    expect(composerAction({ ...idle, voiceActive: true })).toBe('send');
  });

  it('offers stop while a reply is streaming, even with text typed', () => {
    expect(composerAction({ ...idle, sending: true, hasText: true })).toBe('stop');
  });
});

describe('launcherLabel', () => {
  it('uses the label set in the admin', () => {
    expect(launcherLabel('  Ask MIRA  ', 'MIRA', true)).toBe('Ask MIRA');
  });

  it('says "Talk to" for an agent with voice', () => {
    expect(launcherLabel(null, 'angela', true)).toBe('Talk to angela');
  });

  it('says "Chat with" for a text-only agent', () => {
    expect(launcherLabel('   ', 'angela', false)).toBe('Chat with angela');
  });
});

describe('turnsToCommit', () => {
  it('commits finished turns that were not committed yet', () => {
    const entries = [entry(1, 'Hi', true), entry(2, 'Hello there', true), entry(3, 'What are', false)];
    expect(turnsToCommit(entries, new Set([1]), false).map((e) => e.id)).toEqual([2]);
  });

  it('commits unfinished turns too once the conversation has ended', () => {
    const entries = [entry(1, 'Hi', true), entry(3, 'What are your hours', false)];
    expect(turnsToCommit(entries, new Set([1]), true).map((e) => e.id)).toEqual([3]);
  });

  it('skips turns with no words', () => {
    expect(turnsToCommit([entry(1, '   ', true)], new Set(), true)).toEqual([]);
  });
});

describe('tokenExpiry', () => {
  const jwt = (payload: object) => `h.${btoa(JSON.stringify(payload)).replace(/=+$/, '')}.s`;

  it('reads the exp claim in milliseconds', () => {
    expect(tokenExpiry(jwt({ exp: 1_700_000_000 }))).toBe(1_700_000_000_000);
  });

  it('returns null for a token it cannot read', () => {
    expect(tokenExpiry('not-a-jwt')).toBeNull();
    expect(tokenExpiry(jwt({ sub: 'x' }))).toBeNull();
  });
});

describe('a message typed while the agent is still talking', () => {
  const talking = entry(2, 'Our plans are', false);
  const typed: TranscriptEntry = { ...entry(3, 'Which is cheapest?', true), typed: true };

  it('waits for the agent’s words, so the thread keeps its order', () => {
    expect(turnsToCommit([talking, typed], new Set(), false)).toEqual([]);
    const done = { ...talking, final: true };
    expect(turnsToCommit([done, typed], new Set(), false)).toEqual([done, typed]);
  });

  it('is shown right away, below what the agent is saying', () => {
    expect(liveEntries([entry(1, 'Hi', true), talking, typed])).toEqual([talking, typed]);
    expect(liveEntries([entry(1, 'Hi', true)])).toEqual([]);
  });
});
