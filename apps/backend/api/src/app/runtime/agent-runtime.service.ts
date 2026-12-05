import { Injectable, Logger } from '@nestjs/common';
import type { Content } from '@google/genai';
import type { DeploymentSource } from '../../generated/prisma/client';
import type { RuntimeAgent } from '../agents/agent-loader.service';
import { UsageService } from '../analytics/usage.service';
import { AppConfigService } from '../config/app-config.service';
import { ConversationsService } from '../conversations/conversations.service';
import { GeminiError, GeminiService, type TextUsage } from '../gemini/gemini.service';
import { RetrievalService, type RetrievalResult } from '../knowledge/retrieval.service';
import { buildSystemInstruction, DEFAULT_FALLBACK } from './prompt-builder';

export interface ChatRequest {
  agent: RuntimeAgent;
  source: DeploymentSource;
  sessionId: string;
  message: string;
  conversationId?: string;
  origin?: string;
  userAgent?: string;
  /** Public deployments are capped; the owner's playground is not. */
  enforceLimits: boolean;
  signal?: AbortSignal;
}

export interface KnowledgeTrace {
  mode: RetrievalResult['mode'];
  sources: Array<{ name: string; score: number | null }>;
}

export type RuntimeEvent =
  | { type: 'start'; conversationId: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      conversationId: string;
      messageId: string;
      text: string;
      fallback: boolean;
      usage: TextUsage;
      model: string;
      knowledge: KnowledgeTrace;
      latencyMs: number;
    }
  | { type: 'error'; code: string; message: string };

export class RuntimeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/**
 * The centralized AI runtime. Portfolio, chat widget, voice orb and admin playground all
 * converse through here, so an agent behaves the same everywhere:
 * load config → validate → retrieve the agent's own knowledge → apply its instructions →
 * call its Gemini model → persist the conversation → record usage.
 */
@Injectable()
export class AgentRuntimeService {
  private readonly logger = new Logger(AgentRuntimeService.name);

  constructor(
    private readonly gemini: GeminiService,
    private readonly retrieval: RetrievalService,
    private readonly conversations: ConversationsService,
    private readonly usage: UsageService,
    private readonly config: AppConfigService,
  ) {}

  /** Message length / conversation caps for public visitors. */
  limitsFor(agent: RuntimeAgent): { maxMessageChars: number; maxMessagesPerConversation: number } {
    const configured = agent.deployment.settings.maxMessagesPerConversation;
    const serverCap = this.config.publicMaxMessagesPerConversation;
    return {
      maxMessageChars: this.config.publicMaxMessageChars,
      maxMessagesPerConversation: configured ? Math.min(configured, serverCap) : serverCap,
    };
  }

  async *chat(req: ChatRequest): AsyncGenerator<RuntimeEvent> {
    const started = Date.now();
    const message = req.message?.trim() ?? '';
    const limits = this.limitsFor(req.agent);
    const maxChars = req.enforceLimits ? limits.maxMessageChars : 20_000;
    if (!message) throw new RuntimeError('EMPTY_MESSAGE', 'Message cannot be empty.');
    if (message.length > maxChars) {
      throw new RuntimeError('MESSAGE_TOO_LONG', `Messages are limited to ${maxChars} characters.`);
    }

    const conversation = await this.conversations.startOrResume({
      agentId: req.agent.id,
      source: req.source,
      channel: 'TEXT',
      sessionId: req.sessionId,
      origin: req.origin,
      userAgent: req.userAgent,
      conversationId: req.conversationId,
    });
    // Each exchange adds two messages (visitor + assistant).
    if (req.enforceLimits && conversation.messageCount + 2 > limits.maxMessagesPerConversation) {
      throw new RuntimeError(
        'CONVERSATION_LIMIT',
        'This conversation has reached its message limit. Please start a new conversation.',
        429,
      );
    }
    yield { type: 'start', conversationId: conversation.id };

    const history = await this.conversations.history(conversation.id, req.agent.config.historyLimit);
    await this.conversations.addMessage(conversation.id, 'USER', message);

    let retrieval: RetrievalResult = { mode: 'none', chunks: [] };
    try {
      retrieval = await this.retrieval.retrieve(req.agent.id, message);
    } catch (error) {
      this.logger.warn(`Knowledge retrieval failed for agent ${req.agent.id}: ${(error as Error).message}`);
    }
    const knowledge: KnowledgeTrace = {
      mode: retrieval.mode,
      sources: uniqueSources(retrieval),
    };

    const systemInstruction = buildSystemInstruction(req.agent, { channel: 'text', knowledge: retrieval.chunks });
    const contents: Content[] = [
      ...history.map((m) => ({ role: m.role === 'USER' ? 'user' : 'model', parts: [{ text: m.content }] })),
      { role: 'user', parts: [{ text: message }] },
    ];
    const model = this.gemini.resolveTextModel(req.agent.config.model);

    let text = '';
    let usage: TextUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let failure: GeminiError | null = null;
    try {
      for await (const event of this.gemini.generateTextStream({
        model: model.id,
        systemInstruction,
        contents,
        thinkingLevel: req.agent.config.thinkingLevel,
        temperature: req.agent.config.temperature,
        maxOutputTokens: req.agent.config.maxOutputTokens,
        signal: req.signal,
      })) {
        if (event.type === 'delta') {
          text += event.text;
          yield { type: 'delta', text: event.text };
        } else {
          usage = event.usage;
        }
      }
    } catch (error) {
      failure = error instanceof GeminiError ? error : this.gemini.describe(error);
    }

    const latencyMs = Date.now() - started;
    if (failure && failure.code === 'ABORTED') {
      if (text) await this.conversations.addMessage(conversation.id, 'ASSISTANT', text, { interrupted: true, model: model.id });
      return;
    }

    let fallback = false;
    if (!text.trim()) {
      // Nothing usable came back: answer with the agent's configured fallback.
      fallback = true;
      text = req.agent.config.fallbackResponse?.trim() || DEFAULT_FALLBACK;
      yield { type: 'delta', text };
    }

    const saved = await this.conversations.addMessage(conversation.id, 'ASSISTANT', text, {
      model: model.id,
      fallback,
      errorCode: failure?.code ?? null,
      partial: !!failure && !fallback,
      knowledgeMode: knowledge.mode,
      knowledgeSources: knowledge.sources.map((s) => s.name),
      usage,
      latencyMs,
    });

    await this.usage.record({
      agentId: req.agent.id,
      conversationId: conversation.id,
      type: 'TEXT_GENERATION',
      source: req.source,
      model: model.id,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      latencyMs,
      success: !failure,
      errorCode: failure?.code ?? null,
    });

    if (failure && !fallback) {
      yield { type: 'error', code: failure.code, message: failure.message };
    }
    yield {
      type: 'done',
      conversationId: conversation.id,
      messageId: saved.id,
      text,
      fallback,
      usage,
      model: model.id,
      knowledge,
      latencyMs,
    };
  }

  /** Non-streaming convenience wrapper. */
  async chatOnce(req: ChatRequest) {
    let done: Extract<RuntimeEvent, { type: 'done' }> | undefined;
    let error: Extract<RuntimeEvent, { type: 'error' }> | undefined;
    for await (const event of this.chat(req)) {
      if (event.type === 'done') done = event;
      if (event.type === 'error') error = event;
    }
    if (!done) throw new RuntimeError(error?.code ?? 'UPSTREAM', error?.message ?? 'No response.', 502);
    return done;
  }
}

function uniqueSources(result: RetrievalResult): Array<{ name: string; score: number | null }> {
  const map = new Map<string, number | null>();
  for (const chunk of result.chunks) {
    const prev = map.get(chunk.sourceName);
    if (prev === undefined || (chunk.score ?? 0) > (prev ?? 0)) map.set(chunk.sourceName, chunk.score);
  }
  return Array.from(map, ([name, score]) => ({ name, score }));
}
