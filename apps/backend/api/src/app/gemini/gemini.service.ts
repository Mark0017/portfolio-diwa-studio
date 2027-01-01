import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  ApiError,
  FunctionCallingConfigMode,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type GenerateContentConfig,
  type GenerateContentResponse,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Part,
  type Session,
} from '@google/genai';
import { AppConfigService } from '../config/app-config.service';
import { buildModelRegistry, FALLBACK_TEXT_MODELS, type ModelInfo, type ModelRegistry } from './model-registry';

/** How long a model that is out of quota or overloaded is skipped before it is tried again. */
const RETRY_AFTER_MS = 60_000;
/**
 * A model that has not started answering by now counts as overloaded. Healthy replies at the
 * highest thinking level took up to 18 s to start (measured 2026-12-24).
 */
const START_TIMEOUT_MS = 25_000;

export interface GenerateTextParams {
  model: string;
  systemInstruction: string;
  contents: Content[];
  thinkingLevel?: string | null;
  temperature?: number | null;
  maxOutputTokens?: number | null;
  /** Functions the model may ask to have called (see the `calls` event). */
  tools?: FunctionDeclaration[];
  /** False makes the model answer in words. The tools stay declared, as earlier calls refer to them. */
  allowCalls?: boolean;
  signal?: AbortSignal;
}

export interface TextUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

/**
 * `model` names the model that is answering: not always the requested one (see generateTextStream).
 * `calls` asks for functions to be called. To continue, add `content` to the conversation exactly as
 * it is (it carries signatures Gemini checks), then the results.
 */
export type TextStreamEvent =
  | { type: 'model'; model: string }
  | { type: 'delta'; text: string }
  | { type: 'calls'; calls: FunctionCall[]; content: Content }
  | { type: 'usage'; usage: TextUsage };

export interface LiveSessionHandlers {
  onMessage: (message: LiveServerMessage) => void;
  onClose: (reason: string) => void;
  onError: (message: string) => void;
}

/** Thrown for Gemini failures, with a message that is safe to show to end users. */
export class GeminiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * The single integration point with the Gemini API (official @google/genai SDK).
 * The API key never leaves the server.
 */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private client?: GoogleGenAI;
  private availableCache?: { at: number; ids: Set<string> };
  /** Text models that are out of quota or overloaded, and when to try each again. */
  private readonly skipUntil = new Map<string, number>();
  readonly registry: ModelRegistry;

  constructor(private readonly config: AppConfigService) {
    this.registry = buildModelRegistry({
      textOverride: config.geminiTextModels,
      liveOverride: config.geminiLiveModels,
      defaultText: config.geminiDefaultTextModel,
      defaultLive: config.geminiDefaultLiveModel,
    });
  }

  get isConfigured(): boolean {
    return !!this.config.geminiApiKey;
  }

  /**
   * Pinned to v1beta: the Live (voice) endpoint exists only on v1beta/v1alpha, and the SDK's
   * default, v1, refuses it with HTTP 404 and also hides the Live models from models.list.
   */
  private ai(): GoogleGenAI {
    this.client ??= new GoogleGenAI({ apiKey: this.config.requireGemini(), httpOptions: { apiVersion: 'v1beta' } });
    return this.client;
  }

  // ---------------------------------------------------------------- models

  findTextModel(id: string | null | undefined): ModelInfo | undefined {
    return this.registry.text.find((m) => m.id === id);
  }

  findLiveModel(id: string | null | undefined): ModelInfo | undefined {
    return this.registry.live.find((m) => m.id === id);
  }

  /** Validates an admin-supplied text model id. */
  assertTextModel(id: string): ModelInfo {
    const model = this.findTextModel(id);
    if (!model) {
      throw new BadRequestException(`Model "${id}" is not in the allowed model list.`);
    }
    return model;
  }

  /** Resolves the model to use at runtime, falling back to the default if it was retired. */
  resolveTextModel(id: string | null | undefined): ModelInfo {
    const model = this.findTextModel(id);
    if (model) return model;
    this.logger.warn(`Agent model "${id}" is not allowed any more; using ${this.registry.defaultTextModel}.`);
    return this.findTextModel(this.registry.defaultTextModel)!;
  }

  resolveLiveModel(id: string | null | undefined): ModelInfo {
    return this.findLiveModel(id) ?? this.findLiveModel(this.registry.defaultLiveModel)!;
  }

  /**
   * Ids visible to the configured API key (cached for an hour). Returns null when Gemini
   * is not configured or the list call fails, so callers can show "unknown".
   */
  async availableModelIds(): Promise<Set<string> | null> {
    if (!this.isConfigured) return null;
    if (this.availableCache && Date.now() - this.availableCache.at < 60 * 60 * 1000) {
      return this.availableCache.ids;
    }
    try {
      const ids = new Set<string>();
      const pager = await this.ai().models.list({ config: { pageSize: 200 } });
      for await (const model of pager) {
        if (model.name) ids.add(model.name.replace(/^models\//, ''));
      }
      this.availableCache = { at: Date.now(), ids };
      return ids;
    } catch (error) {
      this.logger.warn(`Could not list Gemini models: ${this.describe(error).message}`);
      return null;
    }
  }

  // ------------------------------------------------------------------ text

  buildTextConfig(params: GenerateTextParams, model: ModelInfo): GenerateContentConfig {
    const config: GenerateContentConfig = { systemInstruction: params.systemInstruction };
    if (params.maxOutputTokens) config.maxOutputTokens = params.maxOutputTokens;
    if (model.supportsSampling && params.temperature !== null && params.temperature !== undefined) {
      config.temperature = params.temperature;
    }
    const level = params.thinkingLevel as ThinkingLevel | undefined;
    if (level && model.thinkingLevels.includes(level as never)) {
      config.thinkingConfig = { thinkingLevel: level };
    }
    if (params.tools?.length) {
      config.tools = [{ functionDeclarations: params.tools }];
      if (params.allowCalls === false) {
        config.toolConfig = { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } };
      }
    }
    if (params.signal) config.abortSignal = params.signal;
    return config;
  }

  /**
   * Streams a reply: the model answering, its text deltas, any function calls, then one usage event. When the agent's
   * model is out of quota or overloaded, the next model in FALLBACK_TEXT_MODELS answers instead.
   */
  async *generateTextStream(params: GenerateTextParams): AsyncGenerator<TextStreamEvent> {
    const own = this.resolveTextModel(params.model);
    const models = this.textModelsToTry(own);
    for (const [i, model] of models.entries()) {
      const next = models[i + 1];
      let answered = false;
      try {
        for await (const event of this.streamFrom(model, params, !!next)) {
          answered ||= event.type === 'delta';
          yield event;
        }
        return;
      } catch (error) {
        const problem = capacityProblem(error);
        if (problem) this.skipUntil.set(model.id, Date.now() + RETRY_AFTER_MS);
        // A stand-in model that refuses for any other reason (such as being retired) is passed over too.
        const passOver = !!problem || (model !== own && error instanceof ApiError);
        if (!passOver || !next || answered) throw this.describe(error);
        this.logger.warn(`${model.id} ${problem ?? 'is unavailable'}; switching to ${next.id}.`);
      }
    }
  }

  /** The agent's model, then its stand-ins, without those that failed in the last minute. */
  private textModelsToTry(own: ModelInfo): ModelInfo[] {
    const standIns = FALLBACK_TEXT_MODELS.map((id) => this.findTextModel(id)).filter((m): m is ModelInfo => !!m && m !== own);
    const all = [own, ...standIns];
    const ready = all.filter((m) => (this.skipUntil.get(m.id) ?? 0) <= Date.now());
    return ready.length ? ready : all;
  }

  /** One model's reply. `limitStart` gives up on a model that does not start answering in time. */
  private async *streamFrom(model: ModelInfo, params: GenerateTextParams, limitStart: boolean): AsyncGenerator<TextStreamEvent> {
    const stalled = new AbortController();
    const timer = limitStart ? setTimeout(() => stalled.abort(), START_TIMEOUT_MS) : undefined;
    const signal = params.signal ? AbortSignal.any([params.signal, stalled.signal]) : stalled.signal;
    let stream: AsyncGenerator<GenerateContentResponse>;
    try {
      stream = await this.ai().models.generateContentStream({
        model: model.id,
        contents: params.contents,
        config: this.buildTextConfig({ ...params, signal }, model),
      });
    } catch (error) {
      throw stalled.signal.aborted && !params.signal?.aborted ? new ModelStalledError() : error;
    } finally {
      clearTimeout(timer);
    }
    yield { type: 'model', model: model.id };

    let usage: TextUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    const parts: Part[] = [];
    for await (const chunk of stream) {
      const received = chunk.candidates?.[0]?.content?.parts ?? [];
      parts.push(...received);
      const text = received.map((part) => (part.thought ? '' : (part.text ?? ''))).join('');
      if (text) yield { type: 'delta', text };
      const meta = chunk.usageMetadata;
      if (meta) {
        const inputTokens = (meta.promptTokenCount ?? 0) + (meta.toolUsePromptTokenCount ?? 0);
        const outputTokens = (meta.candidatesTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0);
        usage = {
          inputTokens, outputTokens, totalTokens: meta.totalTokenCount ?? inputTokens + outputTokens,
        };
      }
    }
    const calls = parts.flatMap((part) => (part.functionCall ? [part.functionCall] : []));
    if (calls.length) yield { type: 'calls', calls, content: { role: 'model', parts } };
    yield { type: 'usage', usage };
  }

  // ------------------------------------------------------------ embeddings

  /** Embeds texts with the configured embedding model (768 dimensions). */
  async embed(texts: string[], taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'): Promise<number[][]> {
    const vectors: number[][] = [];
    const batchSize = 32;
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      try {
        const response = await this.ai().models.embedContent({
          model: this.config.geminiEmbeddingModel,
          contents: batch,
          config: { taskType, outputDimensionality: this.config.embeddingDimensions },
        });
        const embeddings = response.embeddings ?? [];
        if (embeddings.length !== batch.length) {
          throw new GeminiError('Embedding response size mismatch.', 'EMBEDDING_MISMATCH');
        }
        for (const embedding of embeddings) {
          vectors.push(normalize(embedding.values ?? []));
        }
      } catch (error) {
        throw error instanceof GeminiError ? error : this.describe(error);
      }
    }
    return vectors;
  }

  // ------------------------------------------------------------------ live

  /** Opens a Live API session. Audio in: PCM16 16 kHz. Audio out: PCM16 24 kHz. */
  async connectLive(model: string, config: LiveConnectConfig, handlers: LiveSessionHandlers, apiKey?: string): Promise<Session> {
    try {
      const client = apiKey ? new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } }) : this.ai();
      return await client.live.connect({
        model,
        config,
        callbacks: {
          onmessage: handlers.onMessage,
          onerror: (e: ErrorEvent) => handlers.onError(apiKey ? 'Live API connection error' : e?.message || 'Live API connection error'),
          onclose: (e: CloseEvent) => handlers.onClose(e?.reason || 'closed'),
        },
      });
    } catch (error) {
      if (apiKey) throw new GeminiError('Could not connect to the configured voice provider.', 'UPSTREAM');
      throw this.describe(error);
    }
  }

  // ---------------------------------------------------------------- errors

  describe(error: unknown): GeminiError {
    if (error instanceof GeminiError) return error;
    if (error instanceof ApiError) {
      const status = error.status;
      this.logger.warn(`Gemini API error ${status}: ${error.message}`);
      if (status === 429) return new GeminiError('The AI service is busy. Please try again shortly.', 'RATE_LIMITED', status);
      if (status === 400) return new GeminiError('The AI service rejected the request.', 'BAD_REQUEST', status);
      if (status === 401 || status === 403) return new GeminiError('The AI service credentials are invalid.', 'AUTH', status);
      if (status === 404) return new GeminiError('The selected AI model is not available.', 'MODEL_NOT_FOUND', status);
      return new GeminiError('The AI service is temporarily unavailable.', 'UPSTREAM', status);
    }
    const message = (error as Error)?.message ?? String(error);
    if ((error as Error)?.name === 'AbortError') return new GeminiError('Request cancelled.', 'ABORTED');
    if (/GEMINI_API_KEY/.test(message)) return new GeminiError('The AI service is not configured.', 'NOT_CONFIGURED', 503);
    this.logger.warn(`Gemini error: ${message}`);
    return new GeminiError('The AI service is temporarily unavailable.', 'UPSTREAM');
  }
}

class ModelStalledError extends Error {}

/** Why a model cannot take this request right now although another one might; null for any other error. */
function capacityProblem(error: unknown): string | null {
  if (error instanceof ModelStalledError) return `did not start answering within ${START_TIMEOUT_MS / 1000} s`;
  if (!(error instanceof ApiError)) return null;
  // 429: a rate limit or quota is used up. 402: the key's prepaid credit is used up.
  if (error.status === 429 || error.status === 402) return 'is out of quota';
  if (error.status === 503) return 'is overloaded';
  return null;
}

function normalize(values: number[]): number[] {
  const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  return norm > 0 ? values.map((v) => v / norm) : values;
}
