import type { LiveConnectConfig } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import { sanitizeVoice } from '../agents/agent-settings';
import { DEFAULT_LIVE_MODELS } from '../gemini/model-registry';
import type { AgentTools } from '../integrations/integrations.service';
import { makeAgent, testRegistry } from '../testing/fixtures';
import { VoiceSession, nativeEmotionAware, rereadLimit, type VoiceSessionDeps, type VoiceSessionParams } from './voice-session';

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

describe('rereadLimit', () => {
  const live1 = { ...DEFAULT_LIVE_MODELS[0], exactTokenCounts: true };
  const other = { ...DEFAULT_LIVE_MODELS[0], exactTokenCounts: false };
  const limits = (chars: number) => {
    const { triggerTokens, slidingWindow } = rereadLimit(live1, chars);
    return { trigger: Number(triggerTokens), target: Number(slidingWindow?.targetTokens) };
  };

  it('limits how much of a long call is read again for each reply', () => {
    const { trigger, target } = limits(9_000);
    expect(trigger).toBeLessThan(20_000);
    expect(target).toBeLessThan(trigger);
  });

  it('leaves the same room for the conversation however long the instructions are', () => {
    const short = limits(0);
    const long = limits(60_000);
    // About four characters per token in English; other languages use more tokens.
    expect(long.target - 60_000 / 4).toBeGreaterThanOrEqual(short.target);
    expect(short.target).toBeGreaterThanOrEqual(6_000);
  });

  it('leaves the limit to Google on models that count more tokens than were sent', () => {
    expect(rereadLimit(other, 9_000)).toEqual({ slidingWindow: {} });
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
    language?: string | null;
  } = {},
) {
  const history = opts.history ?? [];
  const live = { sendClientContent: vi.fn(), sendRealtimeInput: vi.fn(), close: vi.fn() };
  const connectLive = vi.fn(
    async (
      _model: string,
      _config: {
        systemInstruction?: unknown;
        speechConfig?: { languageCode?: string };
        inputAudioTranscription?: { customVocabulary?: string[]; languageCodes?: string[] };
      },
    ) => live,
  );
  const startOrResume = vi.fn(async (_params: { conversationId?: string }) => ({ id: opts.conversationId ?? 'new-conv', messageCount: history.length }));
  const deps = {
    gemini: { resolveLiveModel: () => DEFAULT_LIVE_MODELS[0], connectLive },
    retrieval: { hasKnowledge: async () => false },
    conversations: { startOrResume, history: vi.fn(async () => history), addMessage: vi.fn() },
    usage: { record: vi.fn(async () => undefined) },
    integrations: { toolsFor: async () => null },
  } as unknown as VoiceSessionDeps;
  const ws = { OPEN: 1, readyState: 1, send: vi.fn(), close: vi.fn() };
  const agent = makeAgent({
    language: opts.language ?? null,
    config: {
      voice: sanitizeVoice(
        {
          enabled: true,
          speakGreeting: opts.speakGreeting ?? true,
          greetingText: opts.greetingText === undefined ? 'Hello there!' : opts.greetingText,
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

  it("tells the recognizer and the voice the agent's language when the owner set one", async () => {
    const { liveConfig } = await startSession({ language: 'fil-PH' });
    expect(liveConfig.speechConfig?.languageCode).toBe('fil-PH');
    expect(liveConfig.inputAudioTranscription?.languageCodes).toEqual(['fil-PH']);
  });

  it('leaves the language to automatic detection otherwise', async () => {
    const { liveConfig } = await startSession();
    expect(liveConfig.speechConfig?.languageCode).toBeUndefined();
    expect(liveConfig.inputAudioTranscription?.languageCodes).toBeUndefined();
  });
});

/** A live call with an agent that has knowledge and one integration. */
async function call(apiKey?: string, agent = makeAgent(), source: VoiceSessionParams['source'] = 'EMBED') {
  let receive: (message: object) => void = () => undefined;
  const live = { sendClientContent: vi.fn(), sendRealtimeInput: vi.fn(), sendToolResponse: vi.fn(), close: vi.fn() };
  const connectLive = vi.fn(async (_model: string, _config: LiveConnectConfig, handlers: { onMessage: typeof receive }) => {
    receive = handlers.onMessage;
    return live;
  });
  const run = vi.fn<AgentTools['run']>(async () => ({ name: 'Sales Slack', ok: true, response: { output: 'The team was notified.' } }));
  const toolsFor = vi.fn(async (..._args: unknown[]): Promise<AgentTools> => ({ declarations: [{ name: 'slack' }], timeZone: 'Europe/Paris', run }));
  const addMessage = vi.fn(async (..._args: unknown[]) => undefined);
  const deps = {
    gemini: { resolveLiveModel: () => DEFAULT_LIVE_MODELS[0], connectLive },
    retrieval: { hasKnowledge: async () => true, retrieve: async () => ({ mode: 'full', chunks: [{ sourceName: 'FAQ', content: 'Open 9 to 5.' }] }) },
    conversations: { startOrResume: async () => ({ id: 'c1', messageCount: 0 }), addMessage },
    apiKey,
    usage: { record: vi.fn(async () => undefined) },
    integrations: { toolsFor },
  } as unknown as VoiceSessionDeps;
  const ws = { OPEN: 1, readyState: 1, send: vi.fn(), close: vi.fn() };
  const session = new VoiceSession(ws as never, { agent, source, sessionId: 's1', maxSeconds: 60 }, deps, () => undefined);
  await session.start();
  return { session, live, run, toolsFor, addMessage, connectLive, record: deps.usage.record, config: connectLive.mock.calls[0][1], receive: (message: object) => receive(message), sent: () => ws.send.mock.calls.map(([m]) => String(m)).join('\n') };
}

describe('VoiceSession for an agent with integrations', () => {
  it('uses the agent’s voice key for this call and records the provider totals across turns', async () => {
    const { session, receive, connectLive, record, sent } = await call('only-for-this-call');
    expect(connectLive).toHaveBeenCalledWith(expect.any(String), expect.any(Object), expect.any(Object), 'only-for-this-call');
    receive({ usageMetadata: { promptTokenCount: 20, responseTokenCount: 4, thoughtsTokenCount: 3, totalTokenCount: 29 } });
    receive({ usageMetadata: { promptTokenCount: 50, toolUsePromptTokenCount: 5, responseTokenCount: 10 } });
    await session.close();
    expect(sent()).not.toContain('only-for-this-call');
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      agentId: makeAgent().id, type: 'VOICE_SESSION', inputTokens: 75, outputTokens: 17, totalTokens: 94, success: true,
    }));
  });

  it('makes room for the instructions and the tools when it limits what is read again', async () => {
    const { session, config } = await call();
    const chars = String(config.systemInstruction).length + JSON.stringify(config.tools).length;
    expect(Number(config.contextWindowCompression?.slidingWindow?.targetTokens)).toBeGreaterThanOrEqual(6_000 + chars / 4);
    await session.close();
  });

  it('offers the integrations next to the knowledge search', async () => {
    const { session, config } = await call();
    expect(config.tools).toEqual([{ functionDeclarations: [expect.objectContaining({ name: 'search_knowledge' }), { name: 'slack' }] }]);
    expect(config.systemInstruction).toContain('## Actions');
    expect(config.systemInstruction).toContain('time zone Europe/Paris');
    await session.close();
  });

  it.each([['PLAYGROUND', true], ['EMBED', false], ['EMBED_ORB', false], ['PORTFOLIO', false]] as const)('treats a caller in %s as the owner: %s', async (source, owner) => {
    const { session, toolsFor } = await call(undefined, undefined, source);
    expect(toolsFor).toHaveBeenCalledWith(expect.anything(), { owner });
    await session.close();
  });

  it('acts, answers every call by its id, and keeps the app private', async () => {
    const { session, live, run, receive, sent } = await call();
    receive({ toolCall: { functionCalls: [{ id: '1', name: 'slack', args: { message: 'Call Ana' } }, { id: '2', name: 'search_knowledge', args: { query: 'hours' } }] } });
    await vi.waitFor(() => expect(live.sendToolResponse).toHaveBeenCalled());
    expect(run).toHaveBeenCalledWith({ id: '1', name: 'slack', args: { message: 'Call Ana' } }, 'c1');
    expect(live.sendToolResponse.mock.calls[0][0].functionResponses).toEqual([
      { id: '1', name: 'slack', response: { output: 'The team was notified.' } },
      { id: '2', name: 'search_knowledge', response: { output: [{ source: 'FAQ', content: 'Open 9 to 5.' }] } },
    ]);
    expect(sent().toLowerCase()).not.toContain('slack');
    await session.close();
  });

  it('notes in the conversation what was done', async () => {
    const { session, live, receive, addMessage } = await call();
    receive({ toolCall: { functionCalls: [{ id: '1', name: 'slack', args: {} }] } });
    await vi.waitFor(() => expect(live.sendToolResponse).toHaveBeenCalled());
    receive({ serverContent: { outputTranscription: { text: 'They will call you.' }, turnComplete: true } });
    await vi.waitFor(() => expect(addMessage).toHaveBeenCalled());
    expect(addMessage.mock.calls[0]).toMatchObject(['c1', 'ASSISTANT', 'They will call you.', { actions: [{ name: 'Sales Slack', ok: true }] }]);
    receive({ serverContent: { outputTranscription: { text: 'Bye.' }, turnComplete: true } });
    await vi.waitFor(() => expect(addMessage).toHaveBeenCalledTimes(2));
    expect(addMessage.mock.calls[1][3]).not.toHaveProperty('actions');
    await session.close();
  });
});

describe('VoiceSession when the visitor types during a call', () => {
  const says = (text: string) => ({
    serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.from(text).toString('base64') } }] }, outputTranscription: { text } },
  });
  const saved = (addMessage: { mock: { calls: unknown[][] } }) => addMessage.mock.calls.map(([, role, text, meta]) => [role, text, meta]);
  const voiceTurn = (interrupted: boolean) => expect.objectContaining({ channel: 'voice', interrupted });

  it('passes the message to the agent and saves it as a typed one', async () => {
    const { session, live, addMessage } = await call();
    session.handleControl({ type: 'text', text: '  What are your prices? ' });
    expect(live.sendRealtimeInput).toHaveBeenCalledWith({ text: 'What are your prices?' });
    await vi.waitFor(() => expect(saved(addMessage)).toEqual([['USER', 'What are your prices?', {}]]));
    await session.close();
  });

  it('cuts the agent short, leaves out the rest of what it was saying, and lets the answer through', async () => {
    const { session, receive, addMessage, sent } = await call();
    receive(says('Once upon a time'));
    session.handleControl({ type: 'text', text: 'Stop. What are your prices?' });
    expect(sent()).toContain('"type":"interrupted"');
    receive(says(' there was a lighthouse'));
    expect(sent()).not.toContain('lighthouse');
    receive({ serverContent: { interrupted: true } });
    receive({ serverContent: { turnComplete: true } });
    receive(says('They start at 10.'));
    receive({ serverContent: { turnComplete: true } });
    expect(sent()).toContain('They start at 10.');
    await vi.waitFor(() =>
      expect(saved(addMessage)).toEqual([
        ['ASSISTANT', 'Once upon a time', voiceTurn(true)],
        ['USER', 'Stop. What are your prices?', {}],
        ['ASSISTANT', 'They start at 10.', voiceTurn(false)],
      ]),
    );
    await session.close();
  });

  it('stops audio the browser is still playing after the agent has finished its turn', async () => {
    const { session, receive, sent } = await call();
    receive(says('A long answer.'));
    receive({ serverContent: { turnComplete: true } });
    session.handleControl({ type: 'text', text: 'Thanks' });
    expect(sent()).toContain('"type":"interrupted"');
    receive(says('You are welcome.'));
    expect(sent()).toContain('You are welcome.');
    await session.close();
  });

  it('lets the agent finish first when the owner turned interruptions off', async () => {
    const agent = makeAgent({ config: { voice: sanitizeVoice({ enabled: true, allowInterruptions: false }, testRegistry) } });
    const { session, receive, addMessage, sent } = await call(undefined, agent);
    receive(says('Once upon a time'));
    session.handleControl({ type: 'text', text: 'What are your prices?' });
    receive(says(' there was a lighthouse.'));
    receive({ serverContent: { turnComplete: true } });
    expect(sent()).not.toContain('"type":"interrupted"');
    await vi.waitFor(() =>
      expect(saved(addMessage)).toEqual([
        ['ASSISTANT', 'Once upon a time there was a lighthouse.', voiceTurn(false)],
        ['USER', 'What are your prices?', {}],
      ]),
    );
    await session.close();
  });
});
