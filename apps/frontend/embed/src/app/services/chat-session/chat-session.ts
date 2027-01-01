import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  ChatErrorEvent,
  ChatErrorInfo,
  ChatMessage,
  ConnectionState,
} from '../../shared/models/interface/chat.interface';
import { toPlainText } from '../../shared/utils/markdown';
import { uid } from '../../shared/utils/uid';
import { ConversationStore } from '../conversation-store/conversation-store';
import { ApiError } from '../widget-api/api-error';
import { WidgetApi } from '../widget-api/widget-api';

const FRIENDLY: Partial<Record<ChatErrorInfo['kind'], string>> = {
  network: 'Couldn’t reach the assistant. Check your connection and try again.',
  'rate-limit': 'You’re sending messages quickly. Please wait a moment, then try again.',
  session: 'This chat session has ended. Reload the page to keep chatting.',
  interrupted: 'The reply was interrupted before it finished.',
};

/** Conversation state for the widget: messages, streaming, retries, limits and persistence. */
@Injectable({ providedIn: 'root' })
export class ChatSession {
  private readonly api = inject(WidgetApi);
  private readonly store = inject(ConversationStore);

  private agentId: string | null = null;
  private agentName = 'Assistant';
  private conversationId: string | null = null;
  private controller: AbortController | null = null;
  private unsentText: string | null = null;

  readonly messages = signal<ChatMessage[]>([]);
  readonly draft = signal('');
  readonly limitReached = signal(false);
  /** Friendly explanation when the agent can no longer be used here. */
  readonly unavailable = signal<string | null>(null);
  readonly browserOnline = signal(typeof navigator === 'undefined' || navigator.onLine);
  readonly announcement = signal('');
  /** Increments each time an assistant reply finishes (drives the unread badge). */
  readonly repliesCompleted = signal(0);

  private readonly networkFailed = signal(false);

  readonly sending = computed(() => this.messages().some((m) => m.status === 'pending' || m.status === 'streaming'));
  readonly canReset = computed(() => this.messages().length > 0 || this.limitReached());
  readonly connection = computed<ConnectionState>(() => {
    if (!this.browserOnline() || this.networkFailed()) return 'offline';
    return this.api.renewing() ? 'connecting' : 'online';
  });

  /** Restores the conversation saved for this agent in this browser session. */
  init(agentId: string, agentName: string): void {
    this.agentId = agentId;
    this.agentName = agentName;
    const saved = this.store.load(agentId);
    if (saved) {
      this.conversationId = saved.conversationId;
      this.messages.set(saved.messages);
    }
  }

  setOnline(online: boolean): void {
    this.browserOnline.set(online);
    if (online) this.networkFailed.set(false);
  }

  /** Sends a visitor message. Returns false when nothing was sent. */
  send(text: string): boolean {
    const message = text.trim();
    if (!message || this.sending() || this.limitReached() || this.unavailable()) return false;
    this.messages.update((list) => [
      ...list,
      { id: uid(), role: 'user', text: message, status: 'done', createdAt: Date.now() },
    ]);
    void this.run(message);
    return true;
  }

  /** Adds a finished turn of a voice conversation to the thread, so text and voice read as one conversation. */
  addVoiceTurn(role: ChatMessage['role'], text: string, typed = false): void {
    const clean = text.trim();
    if (!clean) return;
    this.messages.update((list) => [
      ...list,
      { id: uid(), role, text: clean, status: 'done', createdAt: Date.now(), voice: !typed },
    ]);
    this.persist();
  }

  /** The server conversation this thread continues, if one has started. */
  activeConversationId(): string | null {
    return this.conversationId;
  }

  /** A voice session started the conversation: typed messages continue it. */
  adoptConversation(id: string): void {
    if (this.conversationId) return;
    this.conversationId = id;
    this.persist();
  }

  /** Re-sends the visitor message that produced the failed reply `replyId`. */
  retry(replyId: string): void {
    if (this.sending()) return;
    const list = this.messages();
    const index = list.findIndex((m) => m.id === replyId);
    const question = list
      .slice(0, Math.max(index, 0))
      .reverse()
      .find((m) => m.role === 'user');
    if (index < 0 || !question) return;
    this.messages.set(list.filter((m) => m.id !== replyId));
    void this.run(question.text);
  }

  stop(): void {
    this.controller?.abort();
  }

  /** Starts a new conversation. A message blocked by the conversation limit goes back to the composer. */
  reset(): void {
    this.controller?.abort();
    this.controller = null;
    this.conversationId = null;
    this.messages.set([]);
    this.limitReached.set(false);
    if (this.unsentText && !this.draft().trim()) this.draft.set(this.unsentText);
    this.unsentText = null;
    if (this.agentId) this.store.clear(this.agentId);
    this.announce('Started a new conversation.');
  }

  private async run(text: string): Promise<void> {
    const replyId = uid();
    this.messages.update((list) => [
      ...list,
      { id: replyId, role: 'assistant', text: '', status: 'pending', createdAt: Date.now() },
    ]);
    const controller = new AbortController();
    this.controller = controller;
    let finished = false;
    let upstream: ChatErrorEvent | null = null;

    try {
      for await (const event of this.api.chat(text, this.conversationId, controller.signal)) {
        this.networkFailed.set(false);
        switch (event.type) {
          case 'start':
            this.conversationId = event.conversationId;
            break;
          case 'delta':
            this.patch(replyId, (m) => ({ ...m, text: m.text + event.text, status: 'streaming' }));
            break;
          case 'error':
            upstream = event;
            break;
          case 'done':
            finished = true;
            this.conversationId = event.conversationId;
            this.patch(replyId, (m) => ({
              ...m,
              text: event.text || m.text,
              status: 'done',
              partial: !!upstream && !event.fallback,
            }));
            break;
        }
      }
      if (!finished) {
        if (controller.signal.aborted) this.markStopped(replyId);
        else if (upstream) this.fail(replyId, new ApiError('server', upstream.message, 502, upstream.code));
        else this.fail(replyId, new ApiError('interrupted', 'The reply was interrupted.'));
      }
    } catch (error) {
      if (controller.signal.aborted) this.markStopped(replyId);
      else this.fail(replyId, error);
    } finally {
      if (this.controller === controller) this.controller = null;
      this.persist();
    }

    if (finished) {
      const reply = this.messages().find((m) => m.id === replyId);
      if (reply) this.announce(`${this.agentName}: ${toPlainText(reply.text)}`);
      this.repliesCompleted.update((n) => n + 1);
    }
  }

  private fail(replyId: string, error: unknown): void {
    const e =
      error instanceof ApiError
        ? error
        : new ApiError(this.browserOnline() && navigator.onLine ? 'interrupted' : 'network', 'Connection lost.');

    if (e.kind === 'unavailable') {
      this.remove(replyId);
      this.unavailable.set('This assistant isn’t available on this website right now.');
      this.announce('This assistant isn’t available right now.');
      return;
    }
    if (e.kind === 'conversation-limit') {
      this.remove(replyId);
      const last = this.messages().at(-1);
      this.unsentText = last?.role === 'user' ? last.text : null;
      this.limitReached.set(true);
      this.announce('This conversation has reached its message limit.');
      return;
    }
    if (e.kind === 'network') {
      this.networkFailed.set(true);
      if (!navigator.onLine) this.browserOnline.set(false);
    }

    const info: ChatErrorInfo = {
      kind: e.kind,
      code: e.code,
      retryable: e.kind !== 'too-long',
      message: FRIENDLY[e.kind] ?? (e.status >= 400 && e.status < 500 ? e.message : 'The assistant couldn’t reply just now. Please try again.'),
    };
    this.patch(replyId, (m) => ({ ...m, status: 'error', error: info }));
    this.announce(info.message);
  }

  private markStopped(replyId: string): void {
    const reply = this.messages().find((m) => m.id === replyId);
    if (!reply?.text) this.remove(replyId);
    else this.patch(replyId, (m) => ({ ...m, status: 'stopped' }));
  }

  private patch(id: string, change: (message: ChatMessage) => ChatMessage): void {
    this.messages.update((list) => list.map((m) => (m.id === id ? change(m) : m)));
  }

  private remove(id: string): void {
    this.messages.update((list) => list.filter((m) => m.id !== id));
  }

  private persist(): void {
    if (this.agentId) this.store.save(this.agentId, this.conversationId, this.messages());
  }

  /** Polite screen-reader announcement (cleared first so repeats are read again). */
  private announce(text: string): void {
    this.announcement.set('');
    setTimeout(() => this.announcement.set(text.slice(0, 1000)), 50);
  }
}
