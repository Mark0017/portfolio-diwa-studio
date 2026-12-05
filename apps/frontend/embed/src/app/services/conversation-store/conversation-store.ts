import { Injectable } from '@angular/core';
import type { ChatMessage, PersistedConversation } from '../../shared/models/interface/chat.interface';

const PREFIX = 'diwa:conversation:';
const MAX_MESSAGES = 100;

/**
 * Keeps the visitor's conversation for the browser session (sessionStorage, per agent), so
 * reloading the host page shows the same thread and continues the same conversation.
 */
@Injectable({ providedIn: 'root' })
export class ConversationStore {
  load(agentId: string): PersistedConversation | null {
    try {
      const raw = sessionStorage.getItem(PREFIX + agentId);
      if (!raw) return null;
      const data = JSON.parse(raw) as Partial<PersistedConversation>;
      if (data.version !== 1 || !Array.isArray(data.messages)) return null;
      const messages = data.messages.filter(
        (m): m is ChatMessage =>
          !!m &&
          typeof m.id === 'string' &&
          typeof m.text === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          (m.status === 'done' || m.status === 'stopped'),
      );
      return {
        version: 1,
        conversationId: typeof data.conversationId === 'string' ? data.conversationId : null,
        messages,
        updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
      };
    } catch {
      return null;
    }
  }

  save(agentId: string, conversationId: string | null, messages: ChatMessage[]): void {
    const finished = messages
      .filter((m) => m.status === 'done' || m.status === 'stopped')
      .map(({ error: _error, ...m }) => m)
      .slice(-MAX_MESSAGES);
    if (!conversationId && !finished.length) {
      this.clear(agentId);
      return;
    }
    const data: PersistedConversation = { version: 1, conversationId, messages: finished, updatedAt: Date.now() };
    try {
      sessionStorage.setItem(PREFIX + agentId, JSON.stringify(data));
    } catch {
      // Storage full or blocked (privacy settings): the chat still works, it just won't survive a reload.
    }
  }

  clear(agentId: string): void {
    try {
      sessionStorage.removeItem(PREFIX + agentId);
    } catch {
      // ignore
    }
  }
}
