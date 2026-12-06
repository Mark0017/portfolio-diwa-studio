import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  ApiError,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type GenerateContentConfig,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import { AppConfigService } from '../config/app-config.service';
import { buildModelRegistry, type ModelInfo, type ModelRegistry } from './model-registry';

export interface GenerateTextParams {
  model: string;
  systemInstruction: string;
  contents: Content[];
  thinkingLevel?: string | null;
  temperature?: number | null;
  maxOutputTokens?: number | null;
  signal?: AbortSignal;
}

export interface TextUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export type TextStreamEvent = { type: 'delta'; text: string } | { type: 'usage'; usage: TextUsage };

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
    if (params.signal) config.abortSignal = params.signal;
    return config;
  }

  /** Streams a reply. Yields text deltas, then one usage event. */
  async *generateTextStream(params: GenerateTextParams): AsyncGenerator<TextStreamEvent> {
    const model = this.resolveTextModel(params.model);
    let stream: AsyncGenerator<{ text?: string; usageMetadata?: Record<string, number | undefined> }>;
    try {
      stream = (await this.ai().models.generateContentStream({
        model: model.id,
        contents: params.contents,
        config: this.buildTextConfig(params, model),
      })) as never;
    } catch (error) {
      throw this.describe(error);
    }

    let usage: TextUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    try {
      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) yield { type: 'delta', text };
        const meta = chunk.usageMetadata;
        if (meta) {
          usage = {
            inputTokens: meta['promptTokenCount'] ?? 0,
            outputTokens: (meta['responseTokenCount'] ?? 0) + (meta['thoughtsTokenCount'] ?? 0),
            totalTokens: meta['totalTokenCount'] ?? 0,
          };
        }
      }
    } catch (error) {
      throw this.describe(error);
    }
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
  async connectLive(model: string, config: LiveConnectConfig, handlers: LiveSessionHandlers): Promise<Session> {
    try {
      return await this.ai().live.connect({
        model,
        config,
        callbacks: {
          onmessage: handlers.onMessage,
          onerror: (e: ErrorEvent) => handlers.onError(e?.message || 'Live API connection error'),
          onclose: (e: CloseEvent) => handlers.onClose(e?.reason || 'closed'),
        },
      });
    } catch (error) {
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

function normalize(values: number[]): number[] {
  const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  return norm > 0 ? values.map((v) => v / norm) : values;
}
