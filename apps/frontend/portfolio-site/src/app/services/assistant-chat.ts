import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import type { PublicAgent } from './api.types';
import { isAbortError, streamChat } from './chat-stream';
import { PortfolioApi, toApiError } from './portfolio-api';
import { randomId, readJson, removeKey, visitorSessionId, writeJson } from './storage';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** streaming → done | stopped (partial, kept) | error (no usable text) */
  state: 'streaming' | 'done' | 'stopped' | 'error';
}

export interface ChatNotice {
  kind: 'error' | 'limit';
  message: string;
}

export type AssistantPhase = 'idle' | 'loading' | 'ready' | 'offline';

interface StoredChat {
  conversationId: string | null;
  messages: ChatMessage[];
}

interface ActiveSession {
  agentId: string;
  token: string;
  expiresAt: number;
  agent: PublicAgent;
}

const STORAGE_PREFIX = 'diwa.portfolio.chat.';
const MAX_STORED_MESSAGES = 40;
const DEFAULT_MAX_CHARS = 2000;

/**
 * State and runtime for the hero assistant. Talks to the same public runtime as the widget:
 * session (`POST /public/agents/:id/session`, deployment 'portfolio') then streamed chat
 * (`POST /public/chat/stream`). Conversation id and finished messages survive reloads via
 * sessionStorage; the visitor session id lives in localStorage.
 */
@Injectable()
export class AssistantChat {
  private readonly api = inject(PortfolioApi);
  private session: ActiveSession | null = null;
  private conversationId: string | null = null;
  private controller: AbortController | null = null;
  private restoredFor: string | null = null;

  readonly agent = this.api.featuredAgent;
  readonly messages = signal<ChatMessage[]>([]);
  readonly busy = signal(false);
  readonly notice = signal<ChatNotice | null>(null);
  /** Set when the API says the featured agent is no longer available. */
  private readonly unavailable = signal(false);
  private readonly sessionAgent = signal<PublicAgent | null>(null);
  /** Last finished reply, for the screen-reader live region. */
  readonly announcement = signal('');

  readonly phase = computed<AssistantPhase>(() => {
    const status = this.api.agentsStatus();
    if (status === 'idle') return 'idle';
    if (status === 'loading') return 'loading';
    if (status === 'error' || !this.agent() || this.unavailable()) return 'offline';
    return 'ready';
  });

  readonly greeting = computed(() => {
    const agent = this.agent();
    if (!agent) return '';
    const latest = this.sessionAgent();
    return (
      (latest?.id === agent.id ? latest.greeting : null) ??
      agent.greeting ??
      `Hi, I'm ${agent.displayName}. What would you like to know?`
    );
  });

  readonly maxChars = computed(() => this.sessionAgent()?.limits.maxMessageChars ?? DEFAULT_MAX_CHARS);
  readonly hasConversation = computed(() => this.messages().length > 0);

  constructor() {
    // Restore the stored conversation once the featured agent is known.
    effect(() => {
      const agent = this.agent();
      if (!agent || this.restoredFor === agent.id) return;
      this.restoredFor = agent.id;
      const stored = readJson<StoredChat>('session', STORAGE_PREFIX + agent.id);
      this.conversationId = stored?.conversationId ?? null;
      this.messages.set(
        Array.isArray(stored?.messages)
          ? stored.messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
          : [],
      );
    });
  }

  /** Fetches the agents list (shared with the AI Solutions section). Safe to call repeatedly. */
  load(): void {
    void this.api.loadAgents();
  }

  async send(raw: string): Promise<boolean> {
    const text = raw.trim();
    const agent = this.agent();
    if (!text || !agent || this.busy()) return false;
    if (text.length > this.maxChars()) {
      this.notice.set({ kind: 'error', message: `Messages are limited to ${this.maxChars()} characters.` });
      return false;
    }

    this.notice.set(null);
    const replyId = randomId();
    this.messages.update((list) => [
      ...list,
      { id: randomId(), role: 'user', text, state: 'done' },
      { id: replyId, role: 'assistant', text: '', state: 'streaming' },
    ]);
    this.announcement.set(`${agent.displayName} is typing.`);
    this.busy.set(true);
    this.controller = new AbortController();
    try {
      await this.exchange(agent.id, text, replyId, this.controller.signal, false);
    } finally {
      this.busy.set(false);
      this.controller = null;
      this.persist(agent.id);
    }
    return true;
  }

  /** Stops the reply being streamed; the partial text is kept. */
  stop(): void {
    this.controller?.abort();
  }

  /** Re-sends the last question after an error. */
  async retry(): Promise<void> {
    const list = this.messages();
    const lastUser = [...list].reverse().find((m) => m.role === 'user');
    if (!lastUser || this.busy()) return;
    const index = list.lastIndexOf(lastUser);
    // Drop the failed exchange and send it again.
    this.messages.set(list.slice(0, index));
    await this.send(lastUser.text);
  }

  /**
   * Clears the conversation. When it was started because the conversation limit was reached,
   * returns the unanswered question so the composer can offer it again.
   */
  newConversation(): string | null {
    const agent = this.agent();
    const hitLimit = this.notice()?.kind === 'limit';
    const lastUser = [...this.messages()].reverse().find((m) => m.role === 'user');
    this.stop();
    this.conversationId = null;
    this.messages.set([]);
    this.notice.set(null);
    this.announcement.set('Started a new conversation.');
    if (agent) removeKey('session', STORAGE_PREFIX + agent.id);
    return hitLimit && lastUser ? lastUser.text : null;
  }

  private async exchange(
    agentId: string,
    text: string,
    replyId: string,
    signal: AbortSignal,
    retried: boolean,
  ): Promise<void> {
    let finished = false;
    try {
      const token = await this.ensureSession(agentId);
      await streamChat({
        apiUrl: environment.apiUrl,
        token,
        message: text,
        conversationId: this.conversationId,
        signal,
        onEvent: (event) => {
          switch (event.type) {
            case 'start':
              this.conversationId = event.conversationId;
              break;
            case 'delta':
              this.patch(replyId, (m) => ({ ...m, text: m.text + event.text }));
              break;
            case 'done':
              finished = true;
              this.conversationId = event.conversationId || this.conversationId;
              this.patch(replyId, (m) => ({ ...m, text: event.text || m.text, state: 'done' }));
              this.announce(replyId);
              break;
            case 'error':
              finished = true;
              this.patch(replyId, (m) => ({ ...m, state: m.text ? 'stopped' : 'error' }));
              this.notice.set({ kind: 'error', message: this.describe(event.code, event.message) });
              this.announcement.set('The reply was interrupted.');
              break;
          }
        },
      });
      if (!finished) {
        // Stream closed without a final event.
        const reply = this.messages().find((m) => m.id === replyId);
        if (reply?.text) {
          this.patch(replyId, (m) => ({ ...m, state: 'stopped' }));
        } else {
          this.patch(replyId, (m) => ({ ...m, state: 'error' }));
          this.notice.set({ kind: 'error', message: 'The reply was interrupted. Please try again.' });
        }
      }
    } catch (error) {
      if (isAbortError(error)) {
        const reply = this.messages().find((m) => m.id === replyId);
        if (reply?.text) this.patch(replyId, (m) => ({ ...m, state: 'stopped' }));
        else this.messages.update((list) => list.filter((m) => m.id !== replyId));
        this.announcement.set('Reply stopped.');
        return;
      }
      const err = toApiError(error);
      if ((err.code === 'SESSION_EXPIRED' || err.code === 'SESSION_REQUIRED') && !retried) {
        this.session = null;
        return this.exchange(agentId, text, replyId, signal, true);
      }
      this.messages.update((list) => list.filter((m) => m.id !== replyId));
      if (err.code === 'CONVERSATION_LIMIT') {
        this.notice.set({
          kind: 'limit',
          message: 'This conversation has reached its message limit. Start a new one to keep chatting.',
        });
      } else if (err.code === 'AGENT_UNAVAILABLE') {
        this.unavailable.set(true);
      } else {
        this.notice.set({ kind: 'error', message: this.describe(err.code, err.message, err.status) });
      }
      this.announcement.set('The assistant could not reply.');
    }
  }

  private async ensureSession(agentId: string): Promise<string> {
    const current = this.session;
    if (current && current.agentId === agentId && current.expiresAt - Date.now() > 30_000) return current.token;
    const created = await this.api.createSession(agentId, visitorSessionId());
    const expiresAt = Date.parse(created.expiresAt);
    this.session = {
      agentId,
      token: created.token,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 10 * 60_000,
      agent: created.agent,
    };
    this.sessionAgent.set(created.agent);
    return created.token;
  }

  private describe(code: string | undefined, message: string, status?: number): string {
    switch (code) {
      case 'NETWORK':
        return 'Could not reach the assistant. Check your connection and try again.';
      case 'MESSAGE_TOO_LONG':
        return message;
      case 'DOMAIN_NOT_ALLOWED':
      case 'ORIGIN_MISMATCH':
        return 'The assistant is not available on this website right now.';
      default:
        if (status === 429) return 'You are sending messages quickly. Wait a minute, then try again.';
        return message || 'Something went wrong. Please try again.';
    }
  }

  private patch(id: string, change: (m: ChatMessage) => ChatMessage): void {
    this.messages.update((list) => list.map((m) => (m.id === id ? change(m) : m)));
  }

  private announce(replyId: string): void {
    const reply = this.messages().find((m) => m.id === replyId);
    const name = this.agent()?.displayName ?? 'Assistant';
    if (reply?.text) this.announcement.set(`${name} replied: ${reply.text}`);
  }

  private persist(agentId: string): void {
    const messages = this.messages()
      .filter((m) => m.state !== 'streaming' && m.state !== 'error')
      .slice(-MAX_STORED_MESSAGES);
    writeJson('session', STORAGE_PREFIX + agentId, { conversationId: this.conversationId, messages } satisfies StoredChat);
  }
}
