import { Logger } from '@nestjs/common';
import {
  ActivityHandling,
  EndSensitivity,
  Modality,
  StartSensitivity,
  type AudioTranscriptionConfig,
  type ContextWindowCompressionConfig,
  type FunctionCall,
  type FunctionDeclaration,
  type FunctionResponse,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import type { WebSocket } from 'ws';
import type { DeploymentSource } from '../../generated/prisma/client';
import type { RuntimeAgent } from '../agents/agent-loader.service';
import type { VoiceSettings } from '../agents/agent-settings';
import type { UsageService } from '../analytics/usage.service';
import type { ConversationsService } from '../conversations/conversations.service';
import type { GeminiService } from '../gemini/gemini.service';
import type { ModelInfo } from '../gemini/model-registry';
import type { ActionResult, AgentTools, IntegrationsService } from '../integrations/integrations.service';
import type { RetrievalService } from '../knowledge/retrieval.service';
import { buildSystemInstruction } from '../runtime/prompt-builder';

export interface VoiceSessionDeps {
  gemini: GeminiService;
  apiKey?: string;
  retrieval: RetrievalService;
  conversations: ConversationsService;
  usage: UsageService;
  integrations: IntegrationsService;
}

export interface VoiceSessionParams {
  agent: RuntimeAgent;
  source: DeploymentSource;
  sessionId: string;
  origin?: string;
  userAgent?: string;
  maxSeconds: number;
  /** Continue this conversation (e.g. the chat widget's text thread) when it is the visitor's. */
  conversationId?: string;
}

const INPUT_RATE = 16_000;
const OUTPUT_RATE = 24_000;
const MAX_TEXT = 2000;
/** After a typed message, how long the rest of the reply it cut short may still trickle in. */
const STALE_REPLY_MS = 500;
/** Earlier turns handed to the voice model: each clipped, and the whole block capped. */
const PRIOR_TURN_CHARS = 600;
const PRIOR_TOTAL_CHARS = 6000;
/**
 * The model reads the whole call again for every reply. Once the conversation passes the first number
 * of tokens, its oldest part is dropped until the second is left. Speech is about 25 tokens a second,
 * so a usual 5-minute call stays whole and only longer ones lose their beginning.
 */
const CONVERSATION_TOKENS = 12_000;
const KEPT_CONVERSATION_TOKENS = 6000;

const SEARCH_KNOWLEDGE: FunctionDeclaration = {
  name: 'search_knowledge',
  description: "Searches the owner's knowledge base for information relevant to the visitor's question.",
  parametersJsonSchema: {
    type: 'object',
    properties: { query: { type: 'string', description: 'What to look up, in a few words.' } },
    required: ['query'],
  },
};

/** The conversation so far, as plain text for the voice model's instructions (newest kept). */
function priorConversation(history: Array<{ role: string; content: string }>): string {
  const lines: string[] = [];
  let total = 0;
  for (const m of [...history].reverse()) {
    const text = m.content.replace(/\s+/g, ' ').trim().slice(0, PRIOR_TURN_CHARS);
    if (!text) continue;
    const line = `${m.role === 'USER' ? 'Visitor' : 'You'}: ${text}`;
    if (total + line.length > PRIOR_TOTAL_CHARS) break;
    lines.unshift(line);
    total += line.length;
  }
  if (!lines.length) return '';
  return [
    'Conversation so far (typed or spoken earlier in this same conversation). Continue from here; do not greet the visitor again:',
    ...lines,
  ].join('\n');
}

/**
 * What the voice model is asked to say first, so the agent opens the conversation: the owner's
 * greeting (or a short self-introduction) in a new conversation, or a brief "go ahead" when the
 * visitor switches to voice in the middle of one.
 */
export function openingCue(greeting: string | null | undefined, continuing: boolean): string {
  if (continuing) {
    return '(The visitor just switched to voice in the middle of this conversation. In one short sentence, tell them you are listening and invite them to go on. Do not greet them again or repeat earlier answers.)';
  }
  const text = greeting?.trim();
  return text
    ? `(The visitor has just connected. Greet them now in one or two short sentences, along the lines of: "${text}")`
    : '(The visitor has just connected. Greet them warmly in one or two short sentences: say who you are and ask how you can help.)';
}

/** Hints for the visitor's speech recognition: the agent's names, and its language when set. */
export function transcriptionHints(agent: RuntimeAgent): AudioTranscriptionConfig {
  const names = [agent.name, agent.config.appearance.displayName].map((n) => n?.trim()).filter((n): n is string => !!n);
  return { customVocabulary: [...new Set(names)], ...(agent.language ? { languageCodes: [agent.language] } : {}) };
}

/**
 * Whether to send Gemini's native emotion-aware setting. Google removed it from newer Live
 * models and says to omit it there; on those, the prompt asks the agent to adapt instead.
 */
export function nativeEmotionAware(voice: VoiceSettings, model: ModelInfo): boolean {
  return voice.emotionAware && model.supportsAffectiveDialog === true;
}

/**
 * How much of a call the model reads again for each reply. Google counts the instructions and tools
 * too, though it never drops them, so room for those (`fixedChars`) is added: at three characters per
 * token, which is on the safe side for English and Filipino.
 */
export function rereadLimit(model: ModelInfo, fixedChars: number): ContextWindowCompressionConfig {
  if (!model.exactTokenCounts) return { slidingWindow: {} };
  const fixed = Math.ceil(fixedChars / 3);
  return {
    triggerTokens: String(fixed + CONVERSATION_TOKENS),
    slidingWindow: { targetTokens: String(fixed + KEPT_CONVERSATION_TOKENS) },
  };
}

/**
 * One visitor voice conversation: browser ⇄ (this server) ⇄ Gemini Live API.
 * Browser → server: binary PCM16 mono 16 kHz frames, plus JSON control messages.
 * Server → browser: binary PCM16 mono 24 kHz frames, plus JSON events
 * (ready, transcript, interrupted, turn-complete, tool, error, closed).
 */
export class VoiceSession {
  private readonly logger = new Logger('VoiceSession');
  private live?: Session;
  private conversationId?: string;
  private tools: AgentTools | null = null;
  /** What was done in the owner's apps since the last saved turn. */
  private actions: ActionResult[] = [];
  private userText = '';
  private assistantText = '';
  /** Typed messages to save once the turn in progress is saved. */
  private typed: string[] = [];
  /** Gemini is in the middle of a spoken turn. */
  private replying = false;
  /** Until then, what Gemini says still belongs to a reply the visitor cut short by typing. */
  private ignoreReplyUntil = 0;
  /** Messages are saved one after another, so the conversation keeps its order. */
  private saving: Promise<void> = Promise.resolve();
  private inputBytes = 0;
  private outputBytes = 0;
  private inputTokens = 0;
  private outputTokens = 0;
  private totalTokens = 0;
  private failed = false;
  private readonly startedAt = Date.now();
  private limitTimer?: NodeJS.Timeout;
  private closed = false;
  private model = '';

  constructor(
    private readonly ws: WebSocket,
    private readonly params: VoiceSessionParams,
    private readonly deps: VoiceSessionDeps,
    private readonly onEnd: () => void,
  ) {}

  async start(): Promise<void> {
    const { agent } = this.params;
    const voice = agent.config.voice;
    const conversation = await this.deps.conversations.startOrResume({
      agentId: agent.id,
      source: this.params.source,
      channel: 'VOICE',
      sessionId: this.params.sessionId,
      origin: this.params.origin,
      userAgent: this.params.userAgent,
      conversationId: this.params.conversationId,
    });
    this.conversationId = conversation.id;
    // Voice picks up where the text chat left off (and the text chat later sees these turns).
    const history = conversation.messageCount > 0
      ? await this.deps.conversations.history(conversation.id, agent.config.historyLimit).catch(() => [])
      : [];
    const prior = priorConversation(history);

    const hasKnowledge = await this.deps.retrieval.hasKnowledge(agent.id).catch(() => false);
    this.tools = await this.deps.integrations.toolsFor(agent, { owner: this.params.source === 'PLAYGROUND' }).catch((error: Error) => {
      this.logger.warn(`Could not load the integrations of agent ${agent.id}: ${error.message}`);
      return null;
    });
    const functionDeclarations = [...(hasKnowledge ? [SEARCH_KNOWLEDGE] : []), ...(this.tools?.declarations ?? [])];
    const liveModel = this.deps.gemini.resolveLiveModel(voice.liveModel);
    this.model = liveModel.id;

    const sensitivity = (v: 'DEFAULT' | 'LOW' | 'HIGH', kind: 'start' | 'end') => {
      if (v === 'DEFAULT') return undefined;
      if (kind === 'start') return v === 'LOW' ? StartSensitivity.START_SENSITIVITY_LOW : StartSensitivity.START_SENSITIVITY_HIGH;
      return v === 'LOW' ? EndSensitivity.END_SENSITIVITY_LOW : EndSensitivity.END_SENSITIVITY_HIGH;
    };

    const systemInstruction = [
      buildSystemInstruction(agent, { channel: 'voice', knowledgeTool: hasKnowledge, actions: !!this.tools, timeZone: this.tools?.timeZone }),
      prior,
    ]
      .filter(Boolean)
      .join('\n\n');

    const config: LiveConnectConfig = {
      responseModalities: [Modality.AUDIO],
      systemInstruction,
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.voiceName } },
        ...(agent.language && liveModel.supportsLanguageCode ? { languageCode: agent.language } : {}),
      },
      ...(nativeEmotionAware(voice, liveModel) ? { enableAffectiveDialog: true } : {}),
      inputAudioTranscription: transcriptionHints(agent),
      outputAudioTranscription: {},
      realtimeInputConfig: {
        automaticActivityDetection: {
          startOfSpeechSensitivity: sensitivity(voice.startSensitivity, 'start') as StartSensitivity | undefined,
          endOfSpeechSensitivity: sensitivity(voice.endSensitivity, 'end') as EndSensitivity | undefined,
          ...(voice.silenceDurationMs ? { silenceDurationMs: voice.silenceDurationMs } : {}),
        },
        activityHandling: voice.allowInterruptions
          ? ActivityHandling.START_OF_ACTIVITY_INTERRUPTS
          : ActivityHandling.NO_INTERRUPTION,
      },
      contextWindowCompression: rereadLimit(liveModel, systemInstruction.length + JSON.stringify(functionDeclarations).length),
      ...(functionDeclarations.length ? { tools: [{ functionDeclarations }] } : {}),
    };

    this.live = await this.deps.gemini.connectLive(liveModel.id, config, {
      onMessage: (message) => this.handleServerMessage(message),
      onError: (message) => {
        this.failed = true;
        this.logger.warn(`Live API error: ${message}`);
        this.sendJson({ type: 'error', code: 'UPSTREAM', message: 'The voice service had a problem.' });
      },
      onClose: (reason) => {
        if (!this.closed) {
          this.sendJson({ type: 'closed', reason: 'The voice service ended the session.' });
          if (!this.deps.apiKey) this.logger.debug(`Live API closed: ${reason}`);
          void this.close(1011);
        }
      },
    }, this.deps.apiKey);

    this.limitTimer = setTimeout(() => {
      this.sendJson({ type: 'error', code: 'SESSION_LIMIT', message: 'The voice session reached its time limit.' });
      void this.close(4408);
    }, this.params.maxSeconds * 1000);

    this.sendJson({
      type: 'ready',
      conversationId: conversation.id,
      agent: { id: agent.id, name: agent.config.appearance.displayName || agent.name },
      audio: { inputSampleRate: INPUT_RATE, outputSampleRate: OUTPUT_RATE, encoding: 'pcm16le', channels: 1 },
      maxSessionSeconds: this.params.maxSeconds,
      showTranscript: voice.showTranscript,
    });

    // The agent talks first: a greeting in a new conversation, a short "go ahead" in an ongoing one.
    if (voice.speakGreeting) {
      this.live.sendClientContent({
        turns: [{ role: 'user', parts: [{ text: openingCue(voice.greetingText || agent.config.greetingMessage, !!prior) }] }],
        turnComplete: true,
      });
    }
  }

  /** Audio frame from the browser (PCM16 mono 16 kHz). */
  handleAudio(frame: Buffer): void {
    if (!this.live || this.closed || frame.length === 0) return;
    this.inputBytes += frame.length;
    this.live.sendRealtimeInput({ audio: { data: frame.toString('base64'), mimeType: `audio/pcm;rate=${INPUT_RATE}` } });
  }

  /** JSON control message from the browser. */
  handleControl(message: { type?: string; text?: string }): void {
    if (!this.live || this.closed) return;
    switch (message.type) {
      case 'end-audio':
        this.live.sendRealtimeInput({ audioStreamEnd: true });
        break;
      case 'text': {
        const text = String(message.text ?? '').trim().slice(0, MAX_TEXT);
        if (text) this.handleTyped(text);
        break;
      }
      case 'stop':
        void this.close(1000);
        break;
      case 'ping':
        this.sendJson({ type: 'pong' });
        break;
    }
  }

  /** The visitor typed during the call. Like speaking up, it cuts the agent short unless the owner turned that off. */
  private handleTyped(text: string): void {
    this.typed.push(text);
    if (this.params.agent.config.voice.allowInterruptions) {
      // The browser may still be playing a reply that Gemini has already finished.
      this.sendJson({ type: 'interrupted' });
      if (this.replying) this.ignoreReplyUntil = Date.now() + STALE_REPLY_MS;
      this.flushTurn(this.replying);
      this.replying = false;
    } else if (!this.replying) {
      this.flushTurn();
    }
    this.live?.sendRealtimeInput({ text });
  }

  private handleServerMessage(message: LiveServerMessage): void {
    if (this.closed) return;
    const content = message.serverContent;
    if (content) {
      const stale = Date.now() < this.ignoreReplyUntil;
      if (!stale && (content.modelTurn || content.outputTranscription)) this.replying = true;
      for (const part of stale ? [] : (content.modelTurn?.parts ?? [])) {
        const data = part.inlineData?.data;
        if (data) {
          const audio = Buffer.from(data, 'base64');
          this.outputBytes += audio.length;
          if (this.ws.readyState === this.ws.OPEN) this.ws.send(audio, { binary: true });
        }
      }
      if (content.inputTranscription?.text) {
        this.userText += content.inputTranscription.text;
        this.sendJson({ type: 'transcript', role: 'user', text: content.inputTranscription.text });
      }
      if (content.outputTranscription?.text && !stale) {
        this.assistantText += content.outputTranscription.text;
        this.sendJson({ type: 'transcript', role: 'assistant', text: content.outputTranscription.text });
      }
      if (content.interrupted || content.turnComplete) {
        this.replying = false;
        this.ignoreReplyUntil = 0;
      }
      if (content.interrupted) {
        this.sendJson({ type: 'interrupted' });
        this.flushTurn(true);
      }
      if (content.turnComplete) {
        this.flushTurn();
        this.sendJson({ type: 'turn-complete' });
      }
    }

    if (message.toolCall?.functionCalls?.length) {
      void this.handleToolCalls(message.toolCall.functionCalls);
    }
    if (message.usageMetadata) {
      const meta = message.usageMetadata;
      const input = (meta.promptTokenCount ?? 0) + (meta.toolUsePromptTokenCount ?? 0);
      const output = (meta.responseTokenCount ?? 0) + (meta.thoughtsTokenCount ?? 0);
      this.inputTokens += input;
      this.outputTokens += output;
      this.totalTokens += meta.totalTokenCount ?? input + output;
    }
    if (message.goAway) {
      this.sendJson({ type: 'error', code: 'SESSION_ENDING', message: 'The voice session is ending soon.' });
    }
  }

  private async handleToolCalls(calls: FunctionCall[]) {
    // The visitor's browser learns that the agent is busy, not which of the owner's apps it uses.
    this.sendJson({ type: 'tool', name: calls.some((call) => call.name !== SEARCH_KNOWLEDGE.name) ? 'action' : SEARCH_KNOWLEDGE.name });
    const functionResponses = await Promise.all(
      calls.map(async (call) => ({ id: call.id, name: call.name, response: await this.callTool(call) }) as FunctionResponse),
    );
    if (!this.closed) this.live?.sendToolResponse({ functionResponses });
  }

  private async callTool(call: FunctionCall): Promise<Record<string, unknown>> {
    if (call.name === SEARCH_KNOWLEDGE.name) return this.searchKnowledge(String(call.args?.['query'] ?? '').slice(0, 500));
    if (!this.tools || !this.conversationId) return { error: 'There is no such tool.' };
    const result = await this.tools.run(call, this.conversationId);
    this.actions.push(result);
    return result.response;
  }

  private async searchKnowledge(query: string): Promise<Record<string, unknown>> {
    try {
      const { chunks } = await this.deps.retrieval.retrieve(this.params.agent.id, query, 5);
      if (!chunks.length) return { output: 'No relevant information found in the knowledge base.' };
      return { output: chunks.map((c) => ({ source: c.sourceName, content: c.content.slice(0, 2000) })) };
    } catch {
      return { error: 'Knowledge search failed.' };
    }
  }

  /** Persists the finished (or interrupted) turn: what the visitor said, the reply, then what they typed meanwhile. */
  private flushTurn(interrupted = false): void {
    const conversationId = this.conversationId;
    const user = this.userText.trim();
    const assistant = this.assistantText.trim();
    const typed = this.typed.splice(0);
    this.userText = '';
    this.assistantText = '';
    if (!conversationId) return;
    // Kept for the next turn when the agent has not said anything about them yet.
    const actions = assistant ? this.actions.splice(0).map(({ name, ok }) => ({ name, ok })) : [];
    this.saving = this.saving.then(async () => {
      try {
        if (user) await this.deps.conversations.addMessage(conversationId, 'USER', user, { channel: 'voice' });
        if (assistant) {
          await this.deps.conversations.addMessage(conversationId, 'ASSISTANT', assistant, {
            channel: 'voice',
            model: this.model,
            interrupted,
            ...(actions.length ? { actions } : {}),
          });
        }
        for (const text of typed) await this.deps.conversations.addMessage(conversationId, 'USER', text, {});
      } catch (error) {
        this.logger.warn(`Could not save voice transcript: ${(error as Error).message}`);
      }
    });
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.ws.readyState === this.ws.OPEN) this.ws.send(JSON.stringify(payload));
  }

  async close(code = 1000): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.limitTimer) clearTimeout(this.limitTimer);
    this.flushTurn();
    try {
      this.live?.close();
    } catch {
      /* already closed */
    }
    if (this.ws.readyState === this.ws.OPEN) this.ws.close(code);
    this.onEnd();

    if (this.model) {
      // A rejected live connection can fail before the SDK invokes its onError callback.
      if (code === 4500) this.failed = true;
      await this.deps.usage.record({
        agentId: this.params.agent.id,
        conversationId: this.conversationId ?? null,
        type: 'VOICE_SESSION',
        source: this.params.source,
        model: this.model,
        inputTokens: this.inputTokens,
        outputTokens: this.outputTokens,
        totalTokens: this.totalTokens,
        success: !this.failed,
        errorCode: this.failed ? 'UPSTREAM' : null,
        audioInputSeconds: round(this.inputBytes / (INPUT_RATE * 2)),
        audioOutputSeconds: round(this.outputBytes / (OUTPUT_RATE * 2)),
        latencyMs: Date.now() - this.startedAt,
      });
    }
  }
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
