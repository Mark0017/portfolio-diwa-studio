import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextParams, TextStreamEvent } from '../gemini/gemini.service';
import { ChatProvider } from './chat-provider';

const prompt: GenerateTextParams = {
  model: 'gpt-6-luna',
  systemInstruction: 'Help visitors. Knowledge goes here.',
  contents: [{ role: 'user', parts: [{ text: 'Help me' }] }],
  tools: [{ name: 'support', description: 'Contact support', parametersJsonSchema: { type: 'object', properties: {} } }],
};
const secret = 'sk-synthetic-credential';
const sse = (...events: Array<{ type: string } & Record<string, unknown>>) =>
  new Response(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''),
    { headers: { 'Content-Type': 'text/event-stream' } });

async function collect(client: ChatProvider, params: GenerateTextParams) {
  const events: TextStreamEvent[] = [];
  for await (const event of client.generateTextStream(params)) events.push(event);
  return events;
}

describe('per-agent chat providers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('streams OpenAI responses, preserves tool calls and passes results into the same turn', async () => {
    const usage = { input_tokens: 100, output_tokens: 22, total_tokens: 122 };
    const call = { type: 'function_call', id: 'fc_1', call_id: 'call_1', name: 'support', arguments: '{}' };
    const fetch = vi.fn().mockResolvedValueOnce(sse({ type: 'response.completed', response: { output: [call], usage } }))
      .mockResolvedValueOnce(sse({ type: 'response.output_text.delta', delta: 'Done.' },
        { type: 'response.completed', response: { output: [], usage } }));
    vi.stubGlobal('fetch', fetch);
    const client = new ChatProvider('openai', secret);
    const events = await collect(client, prompt);
    expect(events).toContainEqual({ type: 'usage', usage: { inputTokens: 100, outputTokens: 22, totalTokens: 122 } });
    expect(events).toContainEqual(expect.objectContaining({ type: 'calls', calls: [{ id: 'call_1', name: 'support', args: {} }] }));
    const answer = await collect(client, { ...prompt, contents: [
      ...prompt.contents, { role: 'user', parts: [{ functionResponse: { id: 'call_1', name: 'support', response: { output: 'ok' } } }] },
    ] });
    expect(answer[0]).toEqual({ type: 'delta', text: 'Done.' });
    const [url, init] = fetch.mock.calls[1];
    expect(String(url)).toBe('https://api.openai.com/v1/responses');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + secret);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ instructions: prompt.systemInstruction, store: false, model: prompt.model });
    expect(body.input.at(-1)).toMatchObject({ type: 'function_call_output', call_id: 'call_1', output: '{"output":"ok"}' });
    expect(init.body).not.toContain(secret);
  });

  it('streams Claude messages, including cached input in usage', async () => {
    const model = 'claude-sonnet-5-6';
    const fetch = vi.fn().mockResolvedValue(sse(
      { type: 'message_start', message: { id: 'msg_1', model, type: 'message', role: 'assistant', content: [],
        usage: { input_tokens: 15, output_tokens: 1, cache_creation_input_tokens: 5, cache_read_input_tokens: 80 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello!' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
      { type: 'message_stop' },
    ));
    vi.stubGlobal('fetch', fetch);
    const events = await collect(new ChatProvider('anthropic', secret), { ...prompt, model });
    expect(events).toEqual([
      { type: 'delta', text: 'Hello!' },
      { type: 'usage', usage: { inputTokens: 100, outputTokens: 2, totalTokens: 102 } },
    ]);
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toBe('https://api.anthropic.com/v1/messages');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + secret);
    expect(JSON.parse(init.body)).toMatchObject({ model, system: prompt.systemInstruction, messages: [{ role: 'user', content: 'Help me' }] });
    expect(init.body).not.toContain(secret);
  });

  it('sanitizes authentication errors without retrying with another key', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: secret } }), { status: 401 }));
    vi.stubGlobal('fetch', fetch);
    await expect(collect(new ChatProvider('openai', secret), prompt)).rejects.toMatchObject({
      code: 'AUTH', message: expect.not.stringContaining(secret),
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
