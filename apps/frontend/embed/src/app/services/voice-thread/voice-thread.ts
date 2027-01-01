import { Injectable, inject, untracked } from '@angular/core';
import { turnsToCommit } from '../../shared/utils/voice-chat';
import { ChatSession } from '../chat-session/chat-session';
import { VoiceClient } from '../voice/voice-client';

/**
 * Joins voice conversations to the chat thread. Provided next to `VoiceClient` on the widget,
 * so what has been added survives the panel being closed and reopened.
 */
@Injectable()
export class VoiceThread {
  private readonly voice = inject(VoiceClient);
  private readonly chat = inject(ChatSession);
  /** Transcript entry ids already added (unique for the VoiceClient's lifetime). */
  private readonly committed = new Set<number>();
  private lastConversationId: string | null = null;

  /**
   * Adds finished voice turns to the thread, each once, and lets the chat continue the
   * conversation a voice session started. Call from an effect; `showText` is whether voice
   * transcripts are shown (what the visitor typed always is).
   */
  sync(showText: boolean): void {
    const entries = this.voice.transcript().filter((e) => showText || e.typed);
    const phase = this.voice.phase();
    const conversationId = this.voice.conversationId();
    untracked(() => {
      if (conversationId && conversationId !== this.lastConversationId) {
        this.lastConversationId = conversationId;
        this.chat.adoptConversation(conversationId);
      }
      const ended = phase !== 'connecting' && phase !== 'connected';
      for (const turn of turnsToCommit(entries, this.committed, ended)) {
        this.committed.add(turn.id);
        this.chat.addVoiceTurn(turn.role, turn.text, !!turn.typed);
      }
    });
  }
}
