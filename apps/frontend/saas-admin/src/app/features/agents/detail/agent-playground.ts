import { ChangeDetectionStrategy, Component, DestroyRef, Injector, afterNextRender, computed, inject, signal, viewChild, type ElementRef } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../../core/http/api-error';
import { PlaygroundApi } from '../../../shared/api/playground-api';
import type { StreamDone, StreamEvent } from '../../../shared/models';
import { NumberPipe } from '../../../shared/pipes/format.pipes';
import { EmptyState } from '../../../shared/ui/empty-state';
import { RichText } from '../../../shared/ui/rich-text';
import { RETRIEVAL_MODE } from '../../../shared/utils/labels';
import { AgentDetailState } from './agent-detail.state';
import { VoicePlayground } from './voice-playground';

interface ChatTurn {
  id: number;
  prompt: string;
  reply: string;
  result?: StreamDone;
  error?: string;
  stopped?: boolean;
}

const MAX_MESSAGE_LENGTH = 20_000;

@Component({
  selector: 'app-agent-playground',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ReactiveFormsModule, NumberPipe, EmptyState, RichText, VoicePlayground],
  templateUrl: './agent-playground.html',
})
export class AgentPlayground {
  private readonly api = inject(PlaygroundApi);
  private readonly injector = inject(Injector);
  private readonly queryParams = toSignal(inject(ActivatedRoute).queryParamMap);
  private readonly transcript = viewChild<ElementRef<HTMLElement>>('transcript');
  private controller: AbortController | null = null;
  private nextId = 0;
  private conversationId?: string;
  private scrollScheduled = false;

  protected readonly agent = inject(AgentDetailState).agent;
  protected readonly voice = computed(() => this.queryParams()?.get('mode') === 'voice');
  protected readonly input = new FormControl('', { nonNullable: true });
  protected readonly turns = signal<ChatTurn[]>([]);
  protected readonly streaming = signal(false);
  protected readonly retrievalModes = RETRIEVAL_MODE;
  protected readonly maxLength = MAX_MESSAGE_LENGTH;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  protected onComposerKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void this.send();
  }

  protected async send(): Promise<void> {
    const agent = this.agent();
    const prompt = this.input.value.trim();
    if (!agent || !prompt || this.streaming() || prompt.length > MAX_MESSAGE_LENGTH) return;

    const id = this.nextId++;
    const controller = new AbortController();
    this.controller = controller;
    this.turns.update((turns) => [...turns, { id, prompt, reply: '' }]);
    this.input.reset();
    this.streaming.set(true);
    this.scrollToLatest();

    try {
      let finished = false;
      await this.api.streamChat(
        agent.id,
        { message: prompt, conversationId: this.conversationId },
        controller.signal,
        (event) => {
          if (this.controller !== controller || controller.signal.aborted) return;
          if (event.type === 'done' || event.type === 'error') finished = true;
          this.handle(id, event);
        },
      );
      if (this.controller === controller && !finished && !controller.signal.aborted) {
        this.updateTurn(id, (turn) => ({ ...turn, error: 'The connection ended before the reply finished.' }));
      }
    } catch (err) {
      if (this.controller === controller && !controller.signal.aborted) {
        this.updateTurn(id, (turn) => ({ ...turn, error: apiErrorMessage(err, 'Could not get a reply.') }));
      }
    } finally {
      if (this.controller === controller) {
        this.controller = null;
        this.streaming.set(false);
        this.scrollToLatest();
      }
    }
  }

  protected stop(): void {
    if (!this.controller) return;
    this.controller.abort();
    this.controller = null;
    this.streaming.set(false);
    this.turns.update((turns) => turns.map((turn, index) => index === turns.length - 1 ? { ...turn, stopped: true } : turn));
  }

  protected reset(): void {
    this.controller?.abort();
    this.controller = null;
    this.conversationId = undefined;
    this.turns.set([]);
    this.streaming.set(false);
    this.input.reset();
  }

  private handle(id: number, event: StreamEvent): void {
    switch (event.type) {
      case 'start':
        this.conversationId = event.conversationId;
        break;
      case 'delta':
        this.updateTurn(id, (turn) => ({ ...turn, reply: turn.reply + event.text }));
        this.scrollToLatest();
        break;
      case 'done':
        this.conversationId = event.conversationId;
        this.updateTurn(id, (turn) => ({ ...turn, reply: event.text, result: event }));
        this.scrollToLatest();
        break;
      case 'error':
        this.updateTurn(id, (turn) => ({ ...turn, error: event.message }));
        break;
    }
  }

  private updateTurn(id: number, update: (turn: ChatTurn) => ChatTurn): void {
    this.turns.update((turns) => turns.map((turn) => turn.id === id ? update(turn) : turn));
  }

  private scrollToLatest(): void {
    if (this.scrollScheduled || !this.transcript()) return;
    this.scrollScheduled = true;
    afterNextRender({
      write: () => {
        this.scrollScheduled = false;
        const element = this.transcript()?.nativeElement;
        if (element) element.scrollTop = element.scrollHeight;
      },
    }, { injector: this.injector });
  }
}
