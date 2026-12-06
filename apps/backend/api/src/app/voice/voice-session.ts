import { Logger } from '@nestjs/common';
import {
  ActivityHandling,
  EndSensitivity,
  Modality,
  StartSensitivity,
  type AudioTranscriptionConfig,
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
import type { RetrievalService } from '../knowledge/retrieval.service';
import { buildSystemInstruction } from '../runtime/prompt-builder';

export interface VoiceSessionDeps {
  gemini: GeminiService;
  retrieval: RetrievalService;
  conversations: ConversationsService;
  usage: UsageService;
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
/** Earlier turns handed to the voice model: each clipped, and the whole block capped. */
const PRIOR_TURN_CHARS = 600;
const PRIOR_TOTAL_CHARS = 6000;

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
  const languageCode = agent.config.voice.languageCode;
  return { customVocabulary: [...new Set(names)], ...(languageCode ? { languageCodes: [languageCode] } : {}) };
}

/**
 * Whether to send Gemini's native emotion-aware setting. Google removed it from newer Live
 * models and says to omit it there; on those, the prompt asks the agent to adapt instead.
 */
export function nativeEmotionAware(voice: VoiceSettings, model: ModelInfo): boolean {
  return voice.emotionAware && model.supportsAffectiveDialog === true;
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
  private userText = '';
  private assistantText = '';
  private inputBytes = 0;
  private outputBytes = 0;
  private inputTokens = 0;
  private outputTokens = 0;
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
    const liveModel = this.deps.gemini.resolveLiveModel(voice.liveModel);
    this.model = liveModel.id;

    const sensitivity = (v: 'DEFAULT' | 'LOW' | 'HIGH', kind: 'start' | 'end') => {
      if (v === 'DEFAULT') return undefined;
      if (kind === 'start') return v === 'LOW' ? StartSensitivity.START_SENSITIVITY_LOW : StartSensitivity.START_SENSITIVITY_HIGH;
      return v === 'LOW' ? EndSensitivity.END_SENSITIVITY_LOW : EndSensitivity.END_SENSITIVITY_HIGH;
    };

    const config: LiveConnectConfig = {
      responseModalities: [Modality.AUDIO],
      systemInstruction: [buildSystemInstruction(agent, { channel: 'voice', knowledgeTool: hasKnowledge }), prior]
        .filter(Boolean)
        .join('\n\n'),
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice.voiceName } },
        ...(voice.languageCode && liveModel.supportsLanguageCode ? { languageCode: voice.languageCode } : {}),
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
      contextWindowCompression: { slidingWindow: {} },
      ...(hasKnowledge
        ? {
            tools: [
              {
                functionDeclarations: [
                  {
                    name: 'search_knowledge',
                    description: "Searches the owner's knowledge base for information relevant to the visitor's question.",
                    parametersJsonSchema: {
                      type: 'object',
                      properties: { query: { type: 'string', description: 'What to look up, in a few words.' } },
                      required: ['query'],
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    };

    this.live = await this.deps.gemini.connectLive(liveModel.id, config, {
      onMessage: (message) => this.handleServerMessage(message),
      onError: (message) => {
        this.logger.warn(`Live API error: ${message}`);
        this.sendJson({ type: 'error', code: 'UPSTREAM', message: 'The voice service had a problem.' });
      },
      onClose: (reason) => {
        if (!this.closed) {
          this.sendJson({ type: 'closed', reason: 'The voice service ended the session.' });
          this.logger.debug(`Live API closed: ${reason}`);
          void this.close(1011);
        }
      },
    });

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
        if (text) {
          this.flushTurn();
          this.userText = text;
          this.live.sendRealtimeInput({ text });
        }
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

  private handleServerMessage(message: LiveServerMessage): void {
    if (this.closed) return;
    const content = message.serverContent;
    if (content) {
      for (const part of content.modelTurn?.parts ?? []) {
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
      if (content.outputTranscription?.text) {
        this.assistantText += content.outputTranscription.text;
        this.sendJson({ type: 'transcript', role: 'assistant', text: content.outputTranscription.text });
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
      this.inputTokens += message.usageMetadata.promptTokenCount ?? 0;
      this.outputTokens += message.usageMetadata.responseTokenCount ?? 0;
    }
    if (message.goAway) {
      this.sendJson({ type: 'error', code: 'SESSION_ENDING', message: 'The voice session is ending soon.' });
    }
  }

  private async handleToolCalls(calls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>) {
    this.sendJson({ type: 'tool', name: 'search_knowledge' });
    const responses = await Promise.all(
      calls.map(async (call) => {
        if (call.name !== 'search_knowledge') {
          return { id: call.id, name: call.name, response: { error: 'Unknown tool.' } };
        }
        const query = String(call.args?.['query'] ?? '').slice(0, 500);
        try {
          const result = await this.deps.retrieval.retrieve(this.params.agent.id, query, 5);
          return {
            id: call.id,
            name: call.name,
            response: {
              output: result.chunks.length
                ? result.chunks.map((c) => ({ source: c.sourceName, content: c.content.slice(0, 2000) }))
                : 'No relevant information found in the knowledge base.',
            },
          };
        } catch {
          return { id: call.id, name: call.name, response: { error: 'Knowledge search failed.' } };
        }
      }),
    );
    if (!this.closed) this.live?.sendToolResponse({ functionResponses: responses });
  }

  /** Persists the visitor's and the assistant's transcripts for the finished (or interrupted) turn. */
  private flushTurn(interrupted = false): void {
    const conversationId = this.conversationId;
    const user = this.userText.trim();
    const assistant = this.assistantText.trim();
    this.userText = '';
    this.assistantText = '';
    if (!conversationId) return;
    void (async () => {
      try {
        if (user) await this.deps.conversations.addMessage(conversationId, 'USER', user, { channel: 'voice' });
        if (assistant) {
          await this.deps.conversations.addMessage(conversationId, 'ASSISTANT', assistant, {
            channel: 'voice',
            model: this.model,
            interrupted,
          });
        }
      } catch (error) {
        this.logger.warn(`Could not save voice transcript: ${(error as Error).message}`);
      }
    })();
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
      await this.deps.usage.record({
        agentId: this.params.agent.id,
        conversationId: this.conversationId ?? null,
        type: 'VOICE_SESSION',
        source: this.params.source,
        model: this.model,
        inputTokens: this.inputTokens,
        outputTokens: this.outputTokens,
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
