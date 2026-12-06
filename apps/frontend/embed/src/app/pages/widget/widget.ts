import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChatSession } from '../../services/chat-session/chat-session';
import { HostBridge } from '../../services/host-bridge/host-bridge';
import { VoiceClient } from '../../services/voice/voice-client';
import { VoiceThread } from '../../services/voice-thread/voice-thread';
import { ApiError } from '../../services/widget-api/api-error';
import { WidgetApi } from '../../services/widget-api/widget-api';
import { Fab } from '../../shared/component/fab/fab';
import { Panel } from '../../shared/component/panel/panel';
import type { PublicAgent } from '../../shared/models/interface/agent.interface';
import { LAUNCH_PARAMS } from '../../shared/utils/launch-params';
import { launcherLabel } from '../../shared/utils/voice-chat';
import {
  type BoxSize,
  LAUNCHER_GUTTER,
  PANEL_GUTTER,
  panelSize,
  widgetTheme,
} from '../../shared/utils/widget-theme';

type WidgetStatus = 'loading' | 'ready' | 'no-token' | 'unavailable' | 'failed';

/** The loader switches to full-screen at or below this host viewport width (contract §5). */
const MOBILE_MAX_WIDTH = 480;
const CLOSE_ANIMATION_MS = 170;
const RETRY_DELAYS_MS = [1000, 3000, 8000];
const NUDGE_KEY = 'diwa:nudged:';

/**
 * The iframe content: launcher + chat panel for one agent.
 * Size changes are reported to the loader, which fits the iframe around them.
 */
@Component({
  selector: 'app-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Fab, Panel],
  providers: [VoiceClient, VoiceThread],
  templateUrl: './widget.html',
})
export class Widget {
  private readonly api = inject(WidgetApi);
  private readonly bridge = inject(HostBridge);
  private readonly chat = inject(ChatSession);
  private readonly voice = inject(VoiceClient);
  private readonly voiceThread = inject(VoiceThread);
  private readonly injector = inject(Injector);

  protected readonly status = signal<WidgetStatus>('loading');
  protected readonly agent = signal<PublicAgent | null>(null);
  protected readonly open = signal(false);
  protected readonly closing = signal(false);
  protected readonly unread = signal(false);
  protected readonly focusOnOpen = signal(false);
  protected readonly attention = signal(false);
  protected readonly previewUrl = LAUNCH_PARAMS.agentId
    ? `/preview?agentId=${encodeURIComponent(LAUNCH_PARAMS.agentId)}`
    : null;

  private readonly viewport = signal({ width: window.innerWidth, height: window.innerHeight });
  private readonly prefersDark = signal(false);
  private readonly fab = viewChild(Fab);
  private readonly panel = viewChild(Panel);

  private launcherSize: BoxSize | null = null;
  private readyPosted = false;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly side = computed<'left' | 'right'>(() => {
    const position = LAUNCH_PARAMS.position ?? this.agent()?.appearance.position;
    return position === 'bottom-left' ? 'left' : 'right';
  });

  /** iframe size requested while the panel is open. */
  private readonly openFrame = computed<BoxSize>(() => {
    const size = panelSize(this.agent()?.appearance.size);
    return { width: size.width + 2 * PANEL_GUTTER, height: size.height + 2 * PANEL_GUTTER };
  });

  /**
   * The loader makes the open iframe full-screen on small hosts. Otherwise the iframe is exactly
   * the width we asked for, so a narrow iframe of a different width means full-screen.
   */
  protected readonly fullscreen = computed(() => {
    const width = this.viewport().width;
    return width <= MOBILE_MAX_WIDTH && Math.abs(width - this.openFrame().width) > 2;
  });

  protected readonly label = computed(() => {
    const agent = this.agent();
    return agent ? launcherLabel(agent.appearance.launcherLabel, agent.displayName || agent.name, agent.voice.enabled) : '';
  });

  protected readonly theme = computed(() => {
    const agent = this.agent();
    return agent ? widgetTheme(agent.appearance, this.prefersDark()) : {};
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    const listen = <K extends keyof WindowEventMap>(type: K, handler: (event: WindowEventMap[K]) => void) => {
      window.addEventListener(type, handler);
      destroyRef.onDestroy(() => window.removeEventListener(type, handler));
    };

    listen('resize', () => this.viewport.set({ width: window.innerWidth, height: window.innerHeight }));
    listen('online', () => this.chat.setOnline(true));
    listen('offline', () => this.chat.setOnline(false));

    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    this.prefersDark.set(scheme.matches);
    const onScheme = (event: MediaQueryListEvent) => this.prefersDark.set(event.matches);
    scheme.addEventListener('change', onScheme);
    destroyRef.onDestroy(() => {
      scheme.removeEventListener('change', onScheme);
      clearTimeout(this.closeTimer);
    });

    // An expired session token ends a voice conversation; get a fresh one for the next start.
    this.voice.hooks = { sessionExpired: () => void this.api.renewToken().catch(() => undefined) };

    // Voice turns join the chat thread here, not in the panel, so closing the panel loses nothing
    // and reopening it adds nothing twice.
    effect(() => {
      const agent = this.agent();
      if (agent) this.voiceThread.sync(this.voice.showTranscript() ?? agent.voice.showTranscript);
    });

    this.bridge.commands.pipe(takeUntilDestroyed()).subscribe((command) => {
      if (command === 'open') this.openPanel(false);
      else this.closePanel(false);
    });

    // A reply that finishes while the panel is closed shows a dot on the launcher.
    effect(() => {
      if (this.chat.repliesCompleted() > 0 && !untracked(this.open)) this.unread.set(true);
    });

    void this.start();
  }

  protected openPanel(byUser: boolean): void {
    if (this.status() !== 'ready') return;
    if (this.open() && !this.closing()) return;
    clearTimeout(this.closeTimer);
    this.closing.set(false);
    this.bridge.post({ type: 'DIWA_RESIZE', state: 'open', ...this.openFrame() });
    this.focusOnOpen.set(byUser);
    this.unread.set(false);
    this.open.set(true);
  }

  protected closePanel(byUser: boolean): void {
    if (!this.open() || this.closing()) return;
    this.voice.stop(); // closing the panel ends a voice conversation
    const restoreFocus = byUser || !!this.panel()?.containsFocus();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.closing.set(true);
    this.closeTimer = setTimeout(
      () => {
        this.closing.set(false);
        this.open.set(false);
        this.postLauncherSize();
        afterNextRender(() => restoreFocus && this.fab()?.focus(), { injector: this.injector });
      },
      reduceMotion ? 0 : CLOSE_ANIMATION_MS,
    );
  }

  protected onLauncherResized(size: BoxSize): void {
    this.launcherSize = size;
    if (!this.open()) this.postLauncherSize();
  }

  private postLauncherSize(): void {
    if (!this.launcherSize) return;
    const frame = {
      width: this.launcherSize.width + 2 * LAUNCHER_GUTTER,
      height: this.launcherSize.height + 2 * LAUNCHER_GUTTER,
    };
    if (this.readyPosted) {
      this.bridge.post({ type: 'DIWA_RESIZE', state: 'closed', ...frame });
    } else {
      this.readyPosted = true;
      this.bridge.post({ type: 'DIWA_READY', ...frame });
    }
  }

  private async start(): Promise<void> {
    if (!LAUNCH_PARAMS.agentId || (!this.api.hasToken && !LAUNCH_PARAMS.embedded)) {
      this.status.set('no-token');
      return;
    }

    for (let attempt = 0; ; attempt++) {
      try {
        const agent = await this.api.loadAgent();
        this.chat.init(agent.id, agent.displayName || agent.name);
        this.attention.set(this.shouldNudge(agent.id));
        this.agent.set(agent);
        this.status.set('ready');
        return;
      } catch (error) {
        const e = error instanceof ApiError ? error : null;
        const transient = !e || e.kind === 'network' || e.kind === 'rate-limit' || (e.kind === 'server' && e.status >= 500);
        if (transient && attempt < RETRY_DELAYS_MS.length) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
          continue;
        }
        // Nothing is shown on the host page (the loader keeps the iframe hidden until READY).
        console.warn(`[DIWA] Chat widget not shown: ${e?.message ?? String(error)}`);
        this.status.set(e?.kind === 'unavailable' ? 'unavailable' : 'failed');
        return;
      }
    }
  }

  /** The launcher nudges once per browser session, and never when a conversation exists. */
  private shouldNudge(agentId: string): boolean {
    if (this.chat.messages().length) return false;
    try {
      if (sessionStorage.getItem(NUDGE_KEY + agentId)) return false;
      sessionStorage.setItem(NUDGE_KEY + agentId, '1');
    } catch {
      // Storage blocked: nudge anyway, it only plays once per page view.
    }
    return true;
  }
}
