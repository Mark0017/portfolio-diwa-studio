import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ChatSession } from '../../../services/chat-session/chat-session';
import type { PublicAgent } from '../../models/interface/agent.interface';
import type { ChatMessage } from '../../models/interface/chat.interface';
import { Composer } from '../composer/composer';
import { Icon } from '../icon/icon';
import { StatusIndicator } from '../status-indicator/status-indicator';
import { TranscriptMessage } from '../transcript-message/transcript-message';

/** Distance from the bottom (px) within which the thread keeps following new text. */
const STICKY_THRESHOLD = 48;

@Component({
  selector: 'app-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Composer, Icon, StatusIndicator, TranscriptMessage],
  host: {
    '[class.is-left]': "side() === 'left'",
    '[class.is-fullscreen]': 'fullscreen()',
  },
  templateUrl: './panel.html',
  styleUrl: './panel.scss',
})
export class Panel {
  protected readonly chat = inject(ChatSession);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly agent = input.required<PublicAgent>();
  readonly side = input<'left' | 'right'>('right');
  readonly fullscreen = input(false);
  readonly closing = input(false);
  /** Move focus into the composer once shown (only when the visitor opened the panel). */
  readonly autoFocus = input(false);
  readonly closeRequested = output<void>();

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly composer = viewChild(Composer);

  protected readonly avatarOk = signal(true);
  protected readonly showJump = signal(false);
  private stick = true;
  private ignoreScrollUntil = 0;

  protected readonly name = computed(() => this.agent().displayName || this.agent().name);
  protected readonly initials = computed(() => {
    const words = this.name().trim().split(/\s+/).filter(Boolean);
    return ((words[0]?.[0] ?? 'A') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')).toUpperCase();
  });
  protected readonly subtitle = computed(() => {
    const welcome = this.agent().appearance.welcomeMessage;
    if (welcome) return welcome;
    const state = this.chat.connection();
    return state === 'offline' ? 'Offline' : state === 'connecting' ? 'Reconnecting…' : 'Online';
  });
  protected readonly greeting = computed<ChatMessage | null>(() => {
    const text = this.agent().greeting?.trim();
    return text ? { id: 'greeting', role: 'assistant', text, status: 'done', createdAt: 0 } : null;
  });
  protected readonly branding = computed(() => {
    const a = this.agent().appearance;
    return a.showBranding ? a.brandingText?.trim() || 'Powered by DIWA' : null;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    // Follow the conversation while the visitor is at the bottom; otherwise offer a jump pill.
    afterRenderEffect({
      write: () => {
        this.chat.messages();
        this.chat.limitReached();
        const el = this.scroller()?.nativeElement;
        if (!el) return;
        if (this.stick) this.scrollToBottom(el, false);
        else this.showJump.set(true);
      },
    });

    afterNextRender(() => {
      const el = this.scroller()?.nativeElement;
      if (el) {
        this.scrollToBottom(el, false);
        // The iframe grows after the panel mounts; keep the latest message in view.
        const observer = new ResizeObserver(() => this.stick && this.scrollToBottom(el, false));
        observer.observe(el);
        destroyRef.onDestroy(() => observer.disconnect());
      }
      if (this.autoFocus()) this.focusComposer();
    });
  }

  /** True when keyboard focus is inside the panel. */
  containsFocus(): boolean {
    return this.host.nativeElement.contains(document.activeElement);
  }

  protected focusComposer(): void {
    const composer = this.composer();
    if (composer) composer.focus();
    else this.host.nativeElement.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true });
  }

  protected onScroll(): void {
    const el = this.scroller()?.nativeElement;
    if (!el || performance.now() < this.ignoreScrollUntil) return;
    this.stick = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD;
    if (this.stick) this.showJump.set(false);
  }

  protected jumpToLatest(): void {
    const el = this.scroller()?.nativeElement;
    if (!el) return;
    this.stick = true;
    this.showJump.set(false);
    this.scrollToBottom(el, true);
    this.focusComposer();
  }

  protected onSend(text: string): void {
    if (this.chat.send(text)) {
      this.chat.draft.set('');
      this.stick = true;
      this.showJump.set(false);
    }
  }

  protected newConversation(): void {
    this.chat.reset();
    this.stick = true;
    this.showJump.set(false);
    this.focusComposer();
  }

  private scrollToBottom(el: HTMLElement, smooth: boolean): void {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = smooth && !reduce;
    // Intermediate scroll events of a smooth scroll must not unstick the thread.
    if (animate) this.ignoreScrollUntil = performance.now() + 450;
    el.scrollTo({ top: el.scrollHeight, behavior: animate ? 'smooth' : 'auto' });
  }
}
