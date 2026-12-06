import { describe, expect, it, vi } from 'vitest';
import { sanitizeVoice } from '../agents/agent-settings';
import { DEFAULT_LIVE_MODELS } from '../gemini/model-registry';
import { makeAgent, testRegistry } from '../testing/fixtures';
import { VoiceSession, nativeEmotionAware, type VoiceSessionDeps } from './voice-session';

describe('nativeEmotionAware', () => {
  const supporting = { ...DEFAULT_LIVE_MODELS[0], supportsAffectiveDialog: true };
  const lacking = { ...DEFAULT_LIVE_MODELS[0], supportsAffectiveDialog: false };
  const voice = (emotionAware: boolean) => sanitizeVoice({ enabled: true, emotionAware }, testRegistry);

  it('turns on Gemini affective dialog when the agent wants it and the model supports it', () => {
    expect(nativeEmotionAware(voice(true), supporting)).toBe(true);
  });

  it('leaves it off on models that removed it, as Google requires', () => {
    expect(nativeEmotionAware(voice(true), lacking)).toBe(false);
  });

  it('leaves it off when the agent has not asked for it', () => {
    expect(nativeEmotionAware(voice(false), supporting)).toBe(false);
  });
});

type History = Array<{ role: 'USER' | 'ASSISTANT'; content: string }>;

/** Starts a session against fake Gemini / storage and reports what it did. */
async function startSession(
  opts: {
    conversationId?: string;
    history?: History;
    speakGreeting?: boolean;
    greetingText?: string | null;
    languageCode?: string | null;
  } = {},
) {
  const history = opts.history ?? [];
  const live = { sendClientContent: vi.fn(), sendRealtimeInput: vi.fn(), close: vi.fn() };
  const connectLive = vi.fn(
    async (
      _model: string,
      _config: { systemInstruction?: unknown; inputAudioTranscription?: { customVocabulary?: string[]; languageCodes?: string[] } },
    ) => live,
  );
  const startOrResume = vi.fn(async (_params: { conversationId?: string }) => ({ id: opts.conversationId ?? 'new-conv', messageCount: history.length }));
  const deps = {
    gemini: { resolveLiveModel: () => DEFAULT_LIVE_MODELS[0], connectLive },
    retrieval: { hasKnowledge: async () => false },
    conversations: { startOrResume, history: vi.fn(async () => history), addMessage: vi.fn() },
    usage: { record: vi.fn(async () => undefined) },
  } as unknown as VoiceSessionDeps;
  const ws = { OPEN: 1, readyState: 1, send: vi.fn(), close: vi.fn() };
  const agent = makeAgent({
    config: {
      voice: sanitizeVoice(
        {
          enabled: true,
          speakGreeting: opts.speakGreeting ?? true,
          greetingText: opts.greetingText === undefined ? 'Hello there!' : opts.greetingText,
          languageCode: opts.languageCode ?? null,
        },
        testRegistry,
      ),
    },
  });
  const session = new VoiceSession(
    ws as never,
    { agent, source: 'EMBED', sessionId: 's1', maxSeconds: 60, conversationId: opts.conversationId },
    deps,
    () => undefined,
  );
  await session.start();
  await session.close();
  const liveConfig = connectLive.mock.calls[0][1];
  const instruction = String(liveConfig.systemInstruction ?? '');
  /** What the agent was told to say first, if anything. */
  const opening = live.sendClientContent.mock.calls.map((call) => String(call[0]?.turns?.[0]?.parts?.[0]?.text ?? ''));
  return { startOrResume, instruction, live, liveConfig, opening };
}

describe('VoiceSession in a conversation that started as text', () => {
  const chat: History = [
    { role: 'USER', content: 'What plans do you have?' },
    { role: 'ASSISTANT', content: 'Starter and Pro.' },
  ];

  it("continues the visitor's conversation instead of opening a new one", async () => {
    const { startOrResume } = await startSession({ conversationId: 'c-123', history: chat });
    expect(startOrResume.mock.calls[0][0].conversationId).toBe('c-123');
  });

  it('tells the voice model what was already said', async () => {
    const { instruction } = await startSession({ conversationId: 'c-123', history: chat });
    expect(instruction).toContain('Visitor: What plans do you have?');
    expect(instruction).toContain('You: Starter and Pro.');
  });

  it('speaks first without greeting again when the conversation is already underway', async () => {
    const { opening } = await startSession({ conversationId: 'c-123', history: chat });
    expect(opening).toHaveLength(1);
    expect(opening[0]).toContain('listening');
    expect(opening[0]).toContain('Do not greet them again');
  });

  it("greets with the owner's greeting, with no earlier turns, in a brand-new conversation", async () => {
    const { opening, instruction } = await startSession();
    expect(opening).toHaveLength(1);
    expect(opening[0]).toContain('Hello there!');
    expect(instruction).not.toContain('Visitor:');
  });
});

describe('VoiceSession opening line', () => {
  it('introduces itself when the owner has not written a greeting', async () => {
    const { opening } = await startSession({ greetingText: null });
    expect(opening).toHaveLength(1);
    expect(opening[0]).toContain('say who you are');
  });

  it('waits for the visitor when speaking first is turned off', async () => {
    const { live } = await startSession({ speakGreeting: false });
    expect(live.sendClientContent).not.toHaveBeenCalled();
  });
});

describe('VoiceSession transcription hints', () => {
  it("helps the speech recognizer with the agent's name", async () => {
    const { liveConfig } = await startSession();
    expect(liveConfig.inputAudioTranscription?.customVocabulary).toContain('Test Agent');
  });

  it("tells the recognizer the agent's language when the owner set one", async () => {
    const { liveConfig } = await startSession({ languageCode: 'fil-PH' });
    expect(liveConfig.inputAudioTranscription?.languageCodes).toEqual(['fil-PH']);
  });

  it('leaves the language to automatic detection otherwise', async () => {
    const { liveConfig } = await startSession();
    expect(liveConfig.inputAudioTranscription?.languageCodes).toBeUndefined();
  });
});
