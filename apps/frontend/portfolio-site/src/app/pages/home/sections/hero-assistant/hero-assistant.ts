import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { AssistantChat, type ChatMessage } from '../../../../services/assistant-chat';
import { DiwaLoader } from '../../../../services/diwa-loader';
import { agentColors, initialsOf } from '../../../../shared/agent-identity';
import { ASSISTANT_PROMPTS, PROFILE, SOCIAL_LINKS } from '../../../../shared/data/profile.data';
import { whenIdle } from '../../../../shared/idle';
import { renderRichText } from '../../../../shared/rich-text';

interface MessageView extends ChatMessage {
  html: string;
}

/** The hero's live AI assistant: native streamed chat with the featured portfolio agent. */
@Component({
  selector: 'app-hero-assistant',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [AssistantChat],
  templateUrl: './hero-assistant.html',
  styleUrl: './hero-assistant.scss',
})
export class HeroAssistant {
  protected readonly chat = inject(AssistantChat);
  private readonly loader = inject(DiwaLoader);
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');
  private readonly input = viewChild<ElementRef<HTMLTextAreaElement>>('input');
  private readonly htmlCache = new Map<string, { text: string; html: string }>();

  protected readonly prompts = ASSISTANT_PROMPTS;
  protected readonly email = PROFILE.email;
  protected readonly emailHref = SOCIAL_LINKS.find((s) => s.id === 'email')?.href ?? `mailto:${PROFILE.email}`;
  protected readonly draft = signal('');
  protected readonly voiceBusy = signal(false);
  protected readonly voiceError = signal<string | null>(null);

  protected readonly agent = this.chat.agent;
  protected readonly ready = computed(() => this.chat.phase() === 'ready');
  protected readonly colors = computed(() => agentColors(this.agent()?.appearance));
  protected readonly initials = computed(() => initialsOf(this.agent()?.displayName ?? 'AI'));
  protected readonly agentName = computed(() => this.agent()?.displayName ?? 'the assistant');
  protected readonly canSend = computed(() => this.ready() && !this.chat.busy() && !!this.draft().trim());

  /** Messages with their rendered HTML, re-rendered only when a message's text changes. */
  protected readonly view = computed<MessageView[]>(() =>
    this.chat.messages().map((m) => {
      if (m.role === 'user') return { ...m, html: '' };
      const cached = this.htmlCache.get(m.id);
      if (cached && cached.text === m.text) return { ...m, html: cached.html };
      const html = renderRichText(m.text);
      this.htmlCache.set(m.id, { text: m.text, html });
      return { ...m, html };
    }),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    // Load the agents list once the page has rendered and the browser is idle.
    afterNextRender(() => destroyRef.onDestroy(whenIdle(() => this.chat.load())));

    // Keep the newest message in view unless the visitor scrolled up to read.
    effect(() => {
      this.view();
      const el = this.log()?.nativeElement;
      if (!el) return;
      const pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 72;
      if (pinned) requestAnimationFrame(() => (el.scrollTop = el.scrollHeight));
    });
  }

  protected warmUp(): void {
    this.chat.load();
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void this.submit();
    }
  }

  protected async submit(event?: Event): Promise<void> {
    event?.preventDefault();
    if (!this.canSend()) return;
    const text = this.draft();
    this.draft.set('');
    const sent = await this.chat.send(text);
    if (!sent && !this.draft()) this.draft.set(text);
  }

  protected ask(prompt: string): void {
    if (!this.ready() || this.chat.busy()) return;
    void this.chat.send(prompt);
  }

  protected restart(): void {
    const unanswered = this.chat.newConversation();
    if (unanswered) this.draft.set(unanswered);
    this.input()?.nativeElement.focus();
  }

  protected async talk(): Promise<void> {
    const agent = this.agent();
    if (!agent || this.voiceBusy()) return;
    this.voiceError.set(null);
    this.voiceBusy.set(true);
    try {
      // The widget opens with the mic one tap away (the browser needs that tap to allow audio).
      await this.loader.open(agent.id);
    } catch (error) {
      this.voiceError.set((error as Error).message);
    } finally {
      this.voiceBusy.set(false);
    }
  }
}
