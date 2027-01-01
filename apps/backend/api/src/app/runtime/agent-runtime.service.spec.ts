import type { Content } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import { GeminiError, GeminiService, type GenerateTextParams, type TextStreamEvent } from '../gemini/gemini.service';
import type { AgentTools } from '../integrations/integrations.service';
import { fakeConfig, makeAgent } from '../testing/fixtures';
import { AgentRuntimeService, type ChatRequest } from './agent-runtime.service';
import { ChatProvider } from './chat-provider';

const MODEL = 'gemini-3.8-flash';
const usage = (n: number): TextStreamEvent => ({ type: 'usage', usage: { inputTokens: n, outputTokens: n, totalTokens: 2 * n } });

function calls(...args: object[]): TextStreamEvent {
  const list = args.map((a, i) => ({ id: `f${i}`, name: 'slack', args: a as Record<string, unknown> }));
  return { type: 'calls', calls: list, content: { role: 'model', parts: list.map((functionCall) => ({ functionCall, thoughtSignature: 'sig' })) } };
}

/** A runtime whose model streams the given events, one list per request. An Error in a list is thrown. */
function setup(rounds: Array<Array<TextStreamEvent | Error>>, run: AgentTools['run'] | null = null, retrieved: object = { mode: 'none', chunks: [] }) {
  const config = fakeConfig({ publicMaxMessageChars: 2000, publicMaxMessagesPerConversation: 60 });
  const gemini = new GeminiService(config);
  const requests: Array<GenerateTextParams & { contents: Content[] }> = [];
  vi.spyOn(gemini, 'generateTextStream').mockImplementation(async function* (params): AsyncGenerator<TextStreamEvent> {
    requests.push({ ...params, contents: [...params.contents] });
    for (const event of rounds[Math.min(requests.length, rounds.length) - 1]) {
      if (event instanceof Error) throw event;
      yield event;
    }
  });
  const addMessage = vi.fn(async (..._args: unknown[]) => ({ id: 'm1' }));
  const record = vi.fn(async (_usage: { model: string }) => undefined);
  const toolsFor = vi.fn(async (..._args: unknown[]): Promise<AgentTools | null> => (run ? { declarations: [{ name: 'slack' }], timeZone: 'Asia/Manila', run } : null));
  const runtime = new AgentRuntimeService(
    gemini,
    { retrieve: async () => retrieved } as never,
    { startOrResume: async () => ({ id: 'c1', messageCount: 0 }), history: async () => [], addMessage } as never,
    { record } as never,
    config,
    { toolsFor } as never,
    { read: async () => 'test' } as never,
  );
  const chat = (signal?: AbortSignal, agent = makeAgent(), source: ChatRequest['source'] = 'EMBED') =>
    runtime.chatOnce({ agent, source, sessionId: 's1', message: 'Hi', enforceLimits: true, signal });
  /** The metadata saved with the agent's reply. */
  const saved = () => addMessage.mock.calls.at(-1)?.[3];
  return { chat, requests, record, saved, toolsFor };
}

const worked = vi.fn<AgentTools['run']>(async () => ({ name: 'Slack', ok: true, response: { output: 'The team was notified.' } }));

describe('AgentRuntimeService.chat', () => {
  it('records the model that actually answered, not the one the agent started with', async () => {
    const { chat, saved, record } = setup([[{ type: 'model', model: 'gemini-4-hydrogen' }, { type: 'delta', text: 'Hello!' }]]);
    expect(await chat()).toMatchObject({ text: 'Hello!', model: 'gemini-4-hydrogen' });
    expect(saved()).toMatchObject({ model: 'gemini-4-hydrogen' });
    expect(record.mock.calls[0][0].model).toBe('gemini-4-hydrogen');
  });

  it('uses only the selected provider and records its model and tokens for this agent', async () => {
    const { chat, requests, record } = setup([]);
    const model = 'claude-sonnet-5-6';
    const agent = makeAgent({ modelKeys: [{ channel: 'TEXT', provider: 'anthropic', model }] });
    const stream = vi.spyOn(ChatProvider.prototype, 'generateTextStream')
      .mockImplementationOnce(async function* (): AsyncGenerator<TextStreamEvent> {
        yield { type: 'delta', text: 'Hi!' };
        yield usage(12);
      })
      .mockImplementationOnce(() => { throw new GeminiError('Rejected', 'AUTH'); });

    try {
      expect(await chat(undefined, agent)).toMatchObject({ text: 'Hi!', model });
      expect(stream).toHaveBeenCalledWith(expect.objectContaining({ model }));
      expect(record.mock.calls[0][0]).toMatchObject({ agentId: agent.id, model, totalTokens: 24 });
      expect(await chat(undefined, agent)).toMatchObject({ fallback: true });
      expect(record.mock.calls[1][0]).toMatchObject({ agentId: agent.id, model, success: false, errorCode: 'AUTH' });
      expect(requests).toHaveLength(0);
    } finally {
      stream.mockRestore();
    }
  });

  describe('what it sends to the model', () => {
    const chunks = [{ sourceId: 's1', sourceName: 'FAQ', content: 'Open 9 to 5.', score: null }];

    it('puts what changes with every message in that message, after the part Gemini can cache', async () => {
      const { chat, requests } = setup([[{ type: 'delta', text: 'Hi!' }]], null, { mode: 'semantic', chunks });
      await chat();
      const parts = requests[0].contents.at(-1)?.parts?.map((part) => part.text);
      expect(parts).toEqual([expect.stringContaining('Open 9 to 5.'), 'Hi']);
      expect(parts?.[0]).toContain('time zone Asia/Manila');
      expect(requests[0].systemInstruction).not.toContain('Open 9 to 5.');
    });

    it('keeps a small knowledge base in the instructions, where every visitor shares the cached copy', async () => {
      const { chat, requests } = setup([[{ type: 'delta', text: 'Hi!' }]], null, { mode: 'full', chunks });
      await chat();
      expect(requests[0].systemInstruction).toContain('Open 9 to 5.');
      expect(requests[0].contents.at(-1)?.parts?.[0].text).not.toContain('Open 9 to 5.');
    });
  });

  describe('for an agent with integrations', () => {
    it('does what the model asks for, gives it the result, and streams its answer', async () => {
      const asked = calls({ message: 'Call Ana' });
      const { chat, requests, saved, record } = setup(
        [[{ type: 'model', model: MODEL }, { type: 'delta', text: 'One moment.' }, asked, usage(1)], [{ type: 'delta', text: 'They will call you.' }, usage(10)]],
        worked,
      );
      const done = await chat();
      expect(done.text).toBe('One moment.\n\nThey will call you.');
      expect(worked).toHaveBeenCalledWith({ id: 'f0', name: 'slack', args: { message: 'Call Ana' } }, 'c1');
      expect(requests[0].tools).toEqual([{ name: 'slack' }]);
      expect(requests[0].systemInstruction).toContain('## Actions');
      expect(requests[1].contents.slice(1)).toEqual([
        asked.type === 'calls' && asked.content,
        { role: 'user', parts: [{ functionResponse: { id: 'f0', name: 'slack', response: { output: 'The team was notified.' } } }] },
      ]);
      expect(saved()).toMatchObject({ actions: [{ name: 'Slack', ok: true }] });
      expect(record.mock.calls[0][0]).toMatchObject({ inputTokens: 11, outputTokens: 11, totalTokens: 22 });
    });

    it('does not tell the visitor which apps the owner uses', async () => {
      const { chat } = setup([[calls({})], [{ type: 'delta', text: 'Done.' }]], worked);
      expect(JSON.stringify(await chat())).not.toContain('Slack');
    });

    it('makes a model that keeps asking for more answer in the end', async () => {
      const { chat, requests } = setup([[calls({})], [calls({})], [calls({})], [{ type: 'delta', text: 'Done.' }]], worked);
      expect((await chat()).text).toBe('Done.');
      expect(requests.map((r) => r.allowCalls)).toEqual([true, true, true, false]);
    });

    it('does at most five things in one reply', async () => {
      const run = vi.fn<AgentTools['run']>(async () => ({ name: 'Slack', ok: true, response: { output: 'ok' } }));
      const { chat, requests } = setup([[calls({}, {}, {}, {}, {}, {}, {})], [{ type: 'delta', text: 'Done.' }]], run);
      await chat();
      expect(run).toHaveBeenCalledTimes(5);
      // Gemini expects an answer to every call, including those that were not done.
      expect(requests[1].contents.at(-1)?.parts).toHaveLength(7);
    });

    it('says it was done when the action worked but the closing words did not come', async () => {
      const { chat } = setup([[calls({})], [new GeminiError('down', 'UPSTREAM')]], worked);
      const done = await chat();
      expect(done.text).toMatch(/done/i);
      expect(done.fallback).toBe(false);
    });

    it('does not claim that a lookup got something done', async () => {
      const looked: AgentTools['run'] = async () => ({ name: 'Calendar', ok: true, lookup: true, response: { output: 'Free: 10:00' } });
      const { chat } = setup([[{ type: 'delta', text: 'Let me check.' }, calls({})], [new GeminiError('down', 'UPSTREAM')]], looked);
      const done = await chat();
      expect(done.text).not.toMatch(/done/i);
      expect(done.text.length).toBeGreaterThan('Let me check.'.length);
      expect(done.fallback).toBe(true);
    });

    it.each([['PLAYGROUND', true], ['EMBED', false], ['EMBED_ORB', false], ['PORTFOLIO', false]] as const)('treats someone in %s as the owner: %s', async (source, owner) => {
      const { chat, toolsFor } = setup([[{ type: 'delta', text: 'Hi' }]], worked);
      await chat(undefined, makeAgent(), source);
      expect(toolsFor).toHaveBeenCalledWith(expect.anything(), { owner });
    });

    it('uses the normal fallback when the action failed as well', async () => {
      const failed: AgentTools['run'] = async () => ({ name: 'Slack', ok: false, response: { error: 'no' } });
      expect((await setup([[calls({})], [new GeminiError('down', 'UPSTREAM')]], failed).chat()).fallback).toBe(true);
    });

    it('still answers when the integrations cannot be loaded', async () => {
      const { chat, toolsFor } = setup([[{ type: 'delta', text: 'Hello!' }]]);
      toolsFor.mockRejectedValue(new Error('database is away'));
      expect((await chat()).text).toBe('Hello!');
    });
  });
});
