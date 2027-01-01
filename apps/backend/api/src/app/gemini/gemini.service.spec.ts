import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocketServer } from 'ws';
import { fakeConfig } from '../testing/fixtures';
import { GeminiError, GeminiService, type TextStreamEvent } from './gemini.service';

describe('GeminiService.connectLive', () => {
  // The Live endpoint exists only on v1beta (and v1alpha). The SDK's default, v1, answers the
  // WebSocket handshake with HTTP 404, which visitors saw as "Voice service problem".
  it('opens Live sessions on the v1beta endpoint', async () => {
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    // Records the path the SDK asked for, and completes setup the way Gemini does.
    const requestedPath = new Promise<string>((resolve) =>
      server.once('connection', (socket, req) => {
        resolve(req.url ?? '');
        socket.once('message', () => socket.send(JSON.stringify({ setupComplete: {} })));
      }),
    );
    process.env['GOOGLE_GEMINI_BASE_URL'] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const gemini = new GeminiService(fakeConfig({ geminiApiKey: 'test-key', requireGemini: () => 'test-key' }));
      const session = await gemini.connectLive('gemini-4-live', {}, {
        onMessage: () => undefined,
        onClose: () => undefined,
        onError: () => undefined,
      });
      session.close();

      expect(await requestedPath).toMatch(/^\/+ws\/google\.ai\.generativelanguage\.v1beta\.GenerativeService\.BidiGenerateContent\?/);
    } finally {
      delete process.env['GOOGLE_GEMINI_BASE_URL'];
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('GeminiService.generateTextStream when a model cannot answer', () => {
  let server: Server;
  let asked: string[];
  /** HTTP status per model id; anything not listed answers normally. */
  let refuse: Record<string, number>;
  /** Models that go silent, before answering or halfway through, until `release` is called. */
  let silent: Record<string, 'before' | 'halfway'>;
  /** What a model streams instead of its usual greeting, one list of parts per chunk. */
  let replies: Record<string, object[][]>;
  /** Token counts to report, as Gemini names them. */
  let usageMetadata: Record<string, number> | undefined;
  /** The request bodies received. */
  let bodies: unknown[];
  let release: () => void;
  /** Resolves once a model has gone silent. */
  let wentSilent: Promise<void>;

  beforeEach(async () => {
    asked = [];
    refuse = {};
    silent = {};
    replies = {};
    usageMetadata = undefined;
    bodies = [];
    const released = new Promise<void>((resolve) => (release = resolve));
    let markSilent: () => void;
    wentSilent = new Promise<void>((resolve) => (markSilent = resolve));
    const chunk = (parts: object[]) => `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts } }] })}\n\n`;
    const sse = (text: string) => chunk([{ text }]);
    server = createServer(async (req, res) => {
      const model = /models\/([^:]+):/.exec(req.url ?? '')?.[1] ?? '';
      asked.push(model);
      let body = '';
      for await (const data of req) body += data;
      bodies.push(JSON.parse(body));
      const status = refuse[model];
      if (status) {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: status, message: 'refused', status: 'REFUSED' } }));
        return;
      }
      if (silent[model] === 'before') {
        markSilent();
        await released;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      if (silent[model] === 'halfway') {
        res.write(sse('Well, '));
        markSilent();
        await released;
      }
      if (usageMetadata) res.write(`data: ${JSON.stringify({ usageMetadata })}\n\n`);
      res.end(replies[model]?.map(chunk).join('') ?? sse(`Hi from ${model}`));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    process.env['GOOGLE_GEMINI_BASE_URL'] = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    vi.useRealTimers();
    delete process.env['GOOGLE_GEMINI_BASE_URL'];
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const service = (over = {}) => new GeminiService(fakeConfig({ geminiApiKey: 'test-key', requireGemini: () => 'test-key', ...over }));

  async function ask(gemini: GeminiService, signal?: AbortSignal) {
    const events: TextStreamEvent[] = [];
    const contents = [{ role: 'user', parts: [{ text: 'Hi' }] }];
    for await (const event of gemini.generateTextStream({ model: 'gemini-3.8-flash', systemInstruction: 'x', contents, signal })) {
      events.push(event);
    }
    return {
      text: events.map((e) => (e.type === 'delta' ? e.text : '')).join(''),
      model: events.flatMap((e) => (e.type === 'model' ? [e.model] : [])).at(-1),
    };
  }

  it("uses the agent's own model while it has quota", async () => {
    expect(await ask(service())).toEqual({ text: 'Hi from gemini-3.8-flash', model: 'gemini-3.8-flash' });
    expect(asked).toEqual(['gemini-3.8-flash']);
  });

  it.each([
    ['out of quota', 429],
    ['out of prepaid credit', 402],
    ['overloaded', 503],
  ])('switches to the better model when its own is %s, and reports which one answered', async (_why, status) => {
    refuse = { 'gemini-3.8-flash': status };
    expect(await ask(service())).toEqual({ text: 'Hi from gemini-4-hydrogen', model: 'gemini-4-hydrogen' });
  });

  it('keeps going down the list when the better model cannot answer either', async () => {
    refuse = { 'gemini-3.8-flash': 429, 'gemini-4-hydrogen': 404 };
    expect((await ask(service())).model).toBe('gemini-3.6-flash');
  });

  it('skips a model that failed for a minute, then goes back to it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const gemini = service();
    refuse = { 'gemini-3.8-flash': 429 };
    await ask(gemini);
    asked = [];
    await ask(gemini);
    expect(asked).toEqual(['gemini-4-hydrogen']);

    refuse = {};
    vi.setSystemTime(Date.now() + 61_000);
    expect((await ask(gemini)).model).toBe('gemini-3.8-flash');
  });

  it('only switches to models the server allows', async () => {
    refuse = { 'gemini-3.8-flash': 429 };
    const gemini = service({ geminiTextModels: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'] });
    expect((await ask(gemini)).model).toBe('gemini-3.5-flash-lite');
  });

  it('reports the failure when every model is out of quota', async () => {
    refuse = { 'gemini-3.8-flash': 429, 'gemini-4-hydrogen': 429, 'gemini-3.6-flash': 429, 'gemini-3.5-flash-lite': 429 };
    const error = await ask(service()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GeminiError);
    expect((error as GeminiError).code).toBe('RATE_LIMITED');
  });

  it('switches when a model never starts answering', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    silent = { 'gemini-3.8-flash': 'before' };
    const reply = ask(service());
    await wentSilent;
    vi.advanceTimersByTime(24_000);
    expect(asked).toEqual(['gemini-3.8-flash']); // a model that is thinking hard gets time to start
    vi.advanceTimersByTime(1_000);
    expect((await reply).model).toBe('gemini-4-hydrogen');
  });

  it('never cuts off a reply that has started', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    silent = { 'gemini-3.8-flash': 'halfway' };
    const events = service().generateTextStream({ model: 'gemini-3.8-flash', systemInstruction: 'x', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] });
    expect((await events.next()).value).toEqual({ type: 'model', model: 'gemini-3.8-flash' });
    expect((await events.next()).value).toEqual({ type: 'delta', text: 'Well, ' });
    vi.advanceTimersByTime(60_000);
    release();
    expect((await events.next()).value).toEqual({ type: 'delta', text: 'Hi from gemini-3.8-flash' });
  });

  it('keeps waiting when there is no other model to try', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    silent = { 'gemini-3.8-flash': 'before' };
    const reply = ask(service({ geminiTextModels: ['gemini-3.8-flash'] }));
    await wentSilent;
    vi.advanceTimersByTime(60_000);
    release();
    expect((await reply).text).toBe('Hi from gemini-3.8-flash');
  });

  it('stops, without trying another model, when the visitor leaves', async () => {
    silent = { 'gemini-3.8-flash': 'before' };
    const visitor = new AbortController();
    const reply = ask(service(), visitor.signal).catch((e: unknown) => e);
    await wentSilent;
    visitor.abort();
    expect(((await reply) as GeminiError).code).toBe('ABORTED');
    expect(asked).toEqual(['gemini-3.8-flash']);
  });

  it('counts the answer and the thinking as output', async () => {
    usageMetadata = { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 20, totalTokenCount: 35 };
    const events: TextStreamEvent[] = [];
    const contents = [{ role: 'user', parts: [{ text: 'Hi' }] }];
    for await (const event of service().generateTextStream({ model: 'gemini-3.8-flash', systemInstruction: 'x', contents })) events.push(event);
    expect(events.at(-1)).toEqual({ type: 'usage', usage: { inputTokens: 10, outputTokens: 25, totalTokens: 35 } });
  });

  describe('with tools', () => {
    const tools = [{ name: 'slack', description: 'Tells the team.', parametersJsonSchema: { type: 'object', properties: {} } }];
    const contents = [{ role: 'user', parts: [{ text: 'Tell them' }] }];
    const params = { model: 'gemini-3.8-flash', systemInstruction: 'x', contents, tools };

    async function collect(events: AsyncGenerator<TextStreamEvent>) {
      const all: TextStreamEvent[] = [];
      for await (const event of events) all.push(event);
      return all;
    }

    it('hands over the calls together with everything the model sent, which Gemini needs back unchanged', async () => {
      const call = { functionCall: { id: 'f1', name: 'slack', args: { message: 'Hi' } }, thoughtSignature: 'c2ln' };
      const parts = [{ text: 'thinking', thought: true }, { text: 'One moment. ' }, call];
      replies = { 'gemini-3.8-flash': parts.map((part) => [part]) };
      const events = await collect(service().generateTextStream(params));
      expect(events.filter((e) => e.type === 'delta')).toEqual([{ type: 'delta', text: 'One moment. ' }]);
      expect(events.find((e) => e.type === 'calls')).toEqual({
        type: 'calls',
        calls: [call.functionCall],
        content: { role: 'model', parts },
      });
      expect(bodies[0]).toMatchObject({ tools: [{ functionDeclarations: [{ name: 'slack' }] }] });
      expect(bodies[0]).not.toHaveProperty('toolConfig');
    });

    it('can forbid further calls, so a reply always ends', async () => {
      await collect(service().generateTextStream({ ...params, allowCalls: false }));
      expect(bodies[0]).toMatchObject({ toolConfig: { functionCallingConfig: { mode: 'NONE' } } });
    });
  });

  it('does not switch models for other errors', async () => {
    refuse = { 'gemini-3.8-flash': 400 };
    const error = await ask(service()).catch((e: unknown) => e);
    expect((error as GeminiError).code).toBe('BAD_REQUEST');
    expect(asked).toEqual(['gemini-3.8-flash']);
  });
});
