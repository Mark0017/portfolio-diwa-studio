import Anthropic from '@anthropic-ai/sdk';
import type { Content, FunctionCall } from '@google/genai';
import OpenAI from 'openai';
import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
import { GeminiError, type GenerateTextParams, type TextStreamEvent } from '../gemini/gemini.service';

const options = { timeout: 90_000, maxRetries: 0, logLevel: 'off' as const, fetchOptions: { redirect: 'error' as const } };

function history(contents: Content[]) {
  return contents.map(({ role, parts }) => ({
    role: role === 'model' ? 'assistant' as const : 'user' as const,
    content: parts?.map((p) => p.text).join('') ?? '',
  }));
}

function required(value?: string): string {
  if (!value) throw new Error('Incomplete tool call');
  return value;
}

function results(contents: Content[]) {
  return contents.at(-1)?.parts?.flatMap(({ functionResponse: result }) => result ? [{
    id: required(result.id), content: JSON.stringify(result.response), failed: !!result.response?.['error'],
  }] : []) ?? [];
}

function toolCalls(calls: FunctionCall[]): TextStreamEvent {
  return { type: 'calls', calls, content: { role: 'model', parts: calls.map((functionCall) => ({ functionCall })) } };
}

/** One instance per user turn. Keep each provider's native reasoning/tool blocks only until the final reply. */
export class ChatProvider {
  private readonly input: OpenAI.Responses.ResponseInput = [];
  private readonly messages: Anthropic.MessageParam[] = [];

  constructor(private readonly provider: string, private readonly apiKey: string) {}

  async *generateTextStream(params: GenerateTextParams): AsyncGenerator<TextStreamEvent> {
    try {
      if (this.provider === 'openai') yield* this.openAI(params);
      else if (this.provider === 'anthropic') yield* this.claude(params);
      else throw new Error();
    } catch (error) {
      // Never pass an SDK error (which can include request headers or a key fragment) to logs or the visitor.
      if (params.signal?.aborted) throw new GeminiError('Request cancelled.', 'ABORTED');
      const status = (error as { status?: number })?.status;
      if (status === 401 || status === 403) throw new GeminiError('The AI provider rejected the credentials.', 'AUTH');
      if (status === 429) throw new GeminiError('The AI service is busy. Try again later.', 'RATE_LIMITED');
      if (status === 404) throw new GeminiError('The AI model is unavailable.', 'MODEL_NOT_FOUND');
      throw new GeminiError('The AI service could not complete this request.', 'UPSTREAM');
    }
  }

  private async *openAI(p: GenerateTextParams): AsyncGenerator<TextStreamEvent> {
    const client = new OpenAI({ ...options, apiKey: this.apiKey, baseURL: 'https://api.openai.com/v1' });
    if (!this.input.length) this.input.push(...history(p.contents));
    else for (const result of results(p.contents)) {
      this.input.push({ type: 'function_call_output', call_id: result.id, output: result.content });
    }
    const stream = await client.responses.create({
      model: p.model,
      instructions: p.systemInstruction,
      input: this.input,
      store: false,
      include: ['reasoning.encrypted_content'],
      stream: true,
      max_output_tokens: p.maxOutputTokens ?? undefined,
      tools: p.tools?.map((tool) => ({
        type: 'function', name: required(tool.name), description: tool.description,
        parameters: tool.parametersJsonSchema as Record<string, unknown>, strict: false,
      })),
      tool_choice: p.allowCalls === false ? 'none' : undefined,
    }, { signal: p.signal });
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') {
        yield { type: 'delta', text: event.delta };
      }
      if (event.type === 'response.completed' || event.type === 'response.incomplete') {
        const { usage, output } = event.response;
        if (usage) yield { type: 'usage', usage: {
          inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, totalTokens: usage.total_tokens,
        } };
        if (event.type === 'response.incomplete') throw new Error();
        const calls = output.flatMap((item) => item.type === 'function_call'
          ? [{ name: item.name, id: item.call_id, args: JSON.parse(item.arguments) }] : []);
        if (calls.length) {
          this.input.push(...toResponseInputItems(output));
          yield toolCalls(calls);
        }
        return;
      }
    }
    throw new Error();
  }

  private async *claude(p: GenerateTextParams): AsyncGenerator<TextStreamEvent> {
    const client = new Anthropic({ ...options, apiKey: this.apiKey, baseURL: 'https://api.anthropic.com' });
    if (!this.messages.length) {
      const prior = history(p.contents);
      // History can start halfway through an exchange when limited to N messages.
      this.messages.push(...prior.slice(prior.findIndex((m) => m.role === 'user')));
    } else {
      this.messages.push({ role: 'user', content: results(p.contents).map((result) => ({
        type: 'tool_result', tool_use_id: result.id, content: result.content, is_error: result.failed,
      })) });
    }
    const stream = client.messages.stream({
      model: p.model, messages: this.messages, system: p.systemInstruction, max_tokens: p.maxOutputTokens ?? 4096,
      tools: p.tools?.map((tool) => ({
        name: required(tool.name), description: tool.description, input_schema: tool.parametersJsonSchema as Anthropic.Tool.InputSchema,
      })),
      tool_choice: p.allowCalls === false ? { type: 'none' } : undefined,
    }, { signal: p.signal });
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        yield { type: 'delta', text: event.delta.text };
      }
    }
    const { usage, content, stop_reason } = await stream.finalMessage();
    const inputTokens = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    yield { type: 'usage', usage: { inputTokens, outputTokens: usage.output_tokens, totalTokens: inputTokens + usage.output_tokens } };
    if (stop_reason === 'max_tokens') throw new Error();
    if (stop_reason === 'tool_use') {
      this.messages.push({ role: 'assistant', content });
      yield toolCalls(content.flatMap((block) => block.type === 'tool_use'
        ? [{ name: block.name, id: block.id, args: block.input as Record<string, unknown> }] : []));
    }
  }
}
