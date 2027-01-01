import { Injectable, Logger } from '@nestjs/common';
import type { Content, FunctionCall } from '@google/genai';
import type { DeploymentSource } from '../../generated/prisma/client';
import type { RuntimeAgent } from '../agents/agent-loader.service';
import { ModelKeysService } from '../agents/model-keys.service';
import { UsageService } from '../analytics/usage.service';
import { AppConfigService } from '../config/app-config.service';
import { ConversationsService } from '../conversations/conversations.service';
import { GeminiError, GeminiService, type TextUsage } from '../gemini/gemini.service';
import { IntegrationsService, type ActionResult, type AgentTools } from '../integrations/integrations.service';
import { RetrievalService, type RetrievalResult } from '../knowledge/retrieval.service';
import { buildMessageContext, buildSystemInstruction, DEFAULT_FALLBACK } from './prompt-builder';
import { ChatProvider } from './chat-provider';

/** How often the model may act and look at the results before it has to answer. */
const MAX_ACTION_ROUNDS = 3;
const MAX_ACTIONS_PER_REPLY = 5;
/** For when an action worked and the model then failed to say so. A fallback would invite a second try. */
const ACTION_DONE = "That's done.";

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
 * call its selected model → act in the owner's apps when it asks to → persist the conversation → record usage.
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
    private readonly integrations: IntegrationsService,
    private readonly keys: ModelKeysService,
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

    const tools = await this.integrations.toolsFor(req.agent, { owner: req.source === 'PLAYGROUND' }).catch((error: Error) => {
      this.logger.warn(`Could not load the integrations of agent ${req.agent.id}: ${error.message}`);
      return null;
    });

    // A small knowledge base is always sent whole, so it can be cached along with the instructions.
    const wholeKnowledge = retrieval.mode === 'full';
    const systemInstruction = buildSystemInstruction(req.agent, {
      channel: 'text',
      knowledge: wholeKnowledge ? retrieval.chunks : null,
      actions: !!tools,
    });
    const context = buildMessageContext({ knowledge: wholeKnowledge ? null : retrieval.chunks, timeZone: tools?.timeZone });
    const contents: Content[] = [
      ...history.map((m) => ({ role: m.role === 'USER' ? 'user' : 'model', parts: [{ text: m.content }] })),
      { role: 'user', parts: [{ text: context }, { text: message }] },
    ];
    // Replaced by the model that answers, which differs when this one is out of quota or overloaded.
    const key = req.agent.modelKeys.find((entry) => entry.channel === 'TEXT');
    let model = key?.model ?? this.gemini.resolveTextModel(req.agent.config.model).id;

    let text = '';
    /** What the model has said since its last action. */
    let closing = '';
    const actions: ActionResult[] = [];
    const usage: TextUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    let failure: GeminiError | null = null;
    try {
      const provider = key ? new ChatProvider(key.provider, await this.keys.read(req.agent.id, key)) : this.gemini;
      for (let round = 0; ; round++) {
        let calls: FunctionCall[] = [];
        for await (const event of provider.generateTextStream({
          model,
          systemInstruction,
          contents,
          thinkingLevel: req.agent.config.thinkingLevel,
          temperature: req.agent.config.temperature,
          maxOutputTokens: req.agent.config.maxOutputTokens,
          tools: tools?.declarations,
          allowCalls: round < MAX_ACTION_ROUNDS,
          signal: req.signal,
        })) {
          if (event.type === 'delta') {
            const delta = !closing && text ? `\n\n${event.text}` : event.text;
            closing += event.text;
            text += delta;
            yield { type: 'delta', text: delta };
          } else if (event.type === 'model') {
            model = event.model;
          } else if (event.type === 'calls') {
            calls = event.calls;
            contents.push(event.content);
          } else {
            usage.inputTokens += event.usage.inputTokens;
            usage.outputTokens += event.usage.outputTokens;
            usage.totalTokens += event.usage.totalTokens;
          }
        }
        if (!calls.length || !tools || round >= MAX_ACTION_ROUNDS) break;
        contents.push(await this.act(tools, calls, conversation.id, actions));
        closing = '';
      }
    } catch (error) {
      failure = error instanceof GeminiError ? error : key
        ? new GeminiError('The configured AI provider is unavailable.', 'NOT_CONFIGURED')
        : this.gemini.describe(error);
    }

    const latencyMs = Date.now() - started;
    if (failure && failure.code === 'ABORTED') {
      if (text) await this.conversations.addMessage(conversation.id, 'ASSISTANT', text, { interrupted: true, model });
      return;
    }

    // Looking something up is not doing it, but its answer is still missing when no words followed.
    const acted = actions.some((action) => action.ok && !action.lookup);
    const lookedUp = actions.some((action) => action.ok && action.lookup);
    const unanswered = acted || lookedUp ? !closing.trim() : !text.trim();
    const fallback = unanswered && !acted;
    if (unanswered) {
      // Nothing usable came back: answer with the agent's configured fallback.
      const answer = acted ? ACTION_DONE : req.agent.config.fallbackResponse?.trim() || DEFAULT_FALLBACK;
      const delta = text.trim() ? `\n\n${answer}` : answer;
      text = text.trim() ? text + delta : answer;
      yield { type: 'delta', text: delta };
    }

    const saved = await this.conversations.addMessage(conversation.id, 'ASSISTANT', text, {
      model,
      fallback,
      errorCode: failure?.code ?? null,
      partial: !!failure && !unanswered,
      ...(actions.length ? { actions: actions.map(({ name, ok }) => ({ name, ok })) } : {}),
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
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      latencyMs,
      success: !failure,
      errorCode: failure?.code ?? null,
    });

    if (failure && (!unanswered || req.source === 'PLAYGROUND')) {
      yield { type: 'error', code: failure.code, message: failure.message };
    }
    yield {
      type: 'done',
      conversationId: conversation.id,
      messageId: saved.id,
      text,
      fallback,
      usage,
      model,
      knowledge,
      latencyMs,
    };
  }

  /** Carries out the model's calls, notes them in `done`, and returns the results as the next turn. */
  private async act(tools: AgentTools, calls: FunctionCall[], conversationId: string, done: ActionResult[]): Promise<Content> {
    const allowed = MAX_ACTIONS_PER_REPLY - done.length;
    const results = await Promise.all(calls.slice(0, allowed).map((call) => tools.run(call, conversationId)));
    done.push(...results);
    return {
      role: 'user',
      parts: calls.map(({ id, name }, i) => ({
        functionResponse: { id, name, response: results[i]?.response ?? { error: 'Not done: too many actions in one reply.' } },
      })),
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
