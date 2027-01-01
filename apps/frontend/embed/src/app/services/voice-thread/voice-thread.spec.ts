// Angular packages are loaded uncompiled here (no Angular build), so they need the JIT compiler.
import '@angular/compiler';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import type { TranscriptEntry, VoicePhase } from '../../shared/models/interface/voice.interface';
import { ChatSession } from '../chat-session/chat-session';
import { VoiceClient } from '../voice/voice-client';
import { VoiceThread } from './voice-thread';

// The real classes touch browser globals on import; here they only serve as injection tokens.
vi.mock('../voice/voice-client', () => ({ VoiceClient: class VoiceClient {} }));
vi.mock('../chat-session/chat-session', () => ({ ChatSession: class ChatSession {} }));

const turn = (id: number, role: 'user' | 'assistant', text: string, final = true): TranscriptEntry => ({
  id,
  role,
  text,
  final,
  interrupted: false,
});

function setup() {
  const voice = {
    transcript: signal<TranscriptEntry[]>([]),
    phase: signal<VoicePhase>('connected'),
    conversationId: signal<string | null>(null),
  };
  const chat = { addVoiceTurn: vi.fn(), adoptConversation: vi.fn() };
  const injector = Injector.create({
    providers: [
      { provide: VoiceClient, useValue: voice },
      { provide: ChatSession, useValue: chat },
      { provide: VoiceThread, useClass: VoiceThread },
    ],
  });
  const thread = runInInjectionContext(injector, () => injector.get(VoiceThread));
  return { voice, chat, thread };
}

describe('VoiceThread', () => {
  it('adds each finished voice turn to the chat thread once', () => {
    const { voice, chat, thread } = setup();
    voice.transcript.set([turn(1, 'user', 'What plans do you have?'), turn(2, 'assistant', 'Starter and Pro.')]);
    thread.sync(true);
    thread.sync(true);
    expect(chat.addVoiceTurn.mock.calls).toEqual([
      ['user', 'What plans do you have?', false],
      ['assistant', 'Starter and Pro.', false],
    ]);
  });

  it('does not add a past session again when the panel is closed and reopened', () => {
    const { voice, chat, thread } = setup();
    voice.transcript.set([turn(1, 'user', 'Hi'), turn(2, 'assistant', 'Hello!')]);
    voice.phase.set('idle');
    thread.sync(true); // session ended, turns committed
    thread.sync(true); // a newly created panel runs the same sync
    expect(chat.addVoiceTurn).toHaveBeenCalledTimes(2);
  });

  it('adds a turn cut short only once the voice conversation ends', () => {
    const { voice, chat, thread } = setup();
    voice.transcript.set([turn(1, 'user', 'Tell me about', false)]);
    thread.sync(true);
    expect(chat.addVoiceTurn).not.toHaveBeenCalled();
    voice.phase.set('error');
    thread.sync(true);
    expect(chat.addVoiceTurn).toHaveBeenCalledWith('user', 'Tell me about', false);
  });

  it('keeps voice turns out of the thread when transcripts are hidden', () => {
    const { voice, chat, thread } = setup();
    voice.transcript.set([turn(1, 'user', 'Hi')]);
    thread.sync(false);
    expect(chat.addVoiceTurn).not.toHaveBeenCalled();
  });

  it('always keeps what the visitor typed, even when transcripts are hidden', () => {
    const { voice, chat, thread } = setup();
    voice.transcript.set([turn(1, 'assistant', 'Hello', false), { ...turn(2, 'user', 'Which is cheapest?'), typed: true }]);
    thread.sync(false);
    expect(chat.addVoiceTurn.mock.calls).toEqual([['user', 'Which is cheapest?', true]]);
  });

  it("hands the voice session's conversation to the chat once per session", () => {
    const { voice, chat, thread } = setup();
    voice.conversationId.set('conv-1');
    thread.sync(true);
    thread.sync(true);
    expect(chat.adoptConversation.mock.calls).toEqual([['conv-1']]);
  });
});
