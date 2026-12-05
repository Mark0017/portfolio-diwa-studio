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
import { ParentBridge } from '../../services/parent-bridge';
import { PublicApi, toApiFailure } from '../../services/public-api';
import { VoiceClient } from '../../services/voice-client';
import { voiceIssue } from '../../services/voice-issues';
import { VoiceOrb } from '../../shared/components/voice-orb/voice-orb';
import { VoicePanel } from '../../shared/components/voice-panel/voice-panel';
import type { ApiFailure, PublicAgent } from '../../shared/models/interface/agent.interface';
import type { HostToWidgetMessage, WidgetToHostMessage } from '../../shared/models/interface/bridge.interface';
import type { VoiceIssue, VoiceStartAuth, VoiceState } from '../../shared/models/interface/voice.interface';
import { resolveAppearance } from '../../shared/utils/appearance';
import { captureLaunchParams, tokenExpiry } from '../../shared/utils/launch-params';

/** Requested iframe size while open (the loader clamps it, and goes full-screen on phones). */
const PANEL_SIZE = { width: 404, height: 660 };
const LEAVE_MS = 170;
const TOKEN_TIMEOUT_MS = 12_000;
/** Refresh the session token before starting when it expires within this window. */
const TOKEN_MARGIN_MS = 60_000;

const SHORT_STATE: Partial<Record<VoiceState, string>> = {
  connecting: 'Connecting…',
  listening: 'Listening…',
  processing: 'Thinking…',
  speaking: 'Speaking…',
};

type View = 'not-installed' | 'loading' | 'ready' | 'unavailable';

/**
 * Iframe content installed by orb-loader.js: a floating orb launcher that opens the voice panel.
 * Talks to the host page with the DIWA_ORB_* protocol (docs/api-contract.md §5).
 */
@Component({
  selector: 'app-orb-widget',
  imports: [VoicePanel, VoiceOrb],
  providers: [VoiceClient, ParentBridge],
  templateUrl: './orb-widget.html',
  styleUrl: './orb-widget.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrbWidget {
  protected readonly client = inject(VoiceClient);
  private readonly api = inject(PublicApi);
  private readonly bridge = inject(ParentBridge);
  private readonly params = captureLaunchParams();

  protected readonly view = signal<View>('loading');
  protected readonly agent = signal<PublicAgent | null>(null);
  protected readonly loadIssue = signal<VoiceIssue | null>(null);
  protected readonly open = signal(false);
  protected readonly leaving = signal(false);
  protected readonly focusPanel = signal(false);
  protected readonly fullBleed = signal(isFullBleed());
  private readonly prefersDark = signal(window.matchMedia('(prefers-color-scheme: dark)').matches);
  private readonly token = signal<string | null>(this.params.token);

  protected readonly appearance = computed(() =>
    resolveAppearance(this.agent()?.appearance, {
      displayName: this.agent()?.displayName,
      prefersDark: this.prefersDark(),
      defaultTheme: 'light',
    }),
  );
  protected readonly isLeft = computed(() => this.appearance().position === 'bottom-left');
  protected readonly launcherState = computed<VoiceState>(() =>
    this.view() === 'unavailable' ? 'disconnected' : this.client.state(),
  );
  protected readonly launcherText = computed(() => SHORT_STATE[this.client.state()] ?? this.appearance().launcherLabel);
  protected readonly launcherAria = computed(() => {
    const name = this.appearance().displayName;
    const live = SHORT_STATE[this.client.state()];
    return live ? `Open ${name} voice assistant. Conversation in progress: ${live}` : `Open ${name} voice assistant`;
  });

  private readonly launcherWrap = viewChild<ElementRef<HTMLElement>>('launcherWrap');
  private readonly launcherButton = viewChild<ElementRef<HTMLButtonElement>>('launcherButton');
  private readySent = false;
  private leaveTimer?: ReturnType<typeof setTimeout>;
  private restoreFocus = false;
  private tokenRequest: Promise<string> | null = null;
  private settleToken?: (token: string | null, error?: { code: string; message?: string }) => void;
  private lastFailure: ApiFailure | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    const { token, parentOrigin } = this.params;
    if (!token || !parentOrigin || !this.bridge.framed) {
      this.view.set('not-installed');
      return;
    }

    this.bridge.listen([parentOrigin], (data) => this.onHostMessage(data as HostToWidgetMessage));
    this.client.hooks = { sessionExpired: () => void this.requestToken().catch(() => undefined) };
    void this.loadAgent();

    // Report the launcher's real size whenever it renders or changes (label, state text).
    effect((onCleanup) => {
      const el = this.launcherWrap()?.nativeElement;
      if (!el) return;
      const observer = new ResizeObserver(() => this.reportLauncherSize(el));
      observer.observe(el);
      onCleanup(() => observer.disconnect());
    });

    afterNextRender(() => {
      const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const onDark = (event: MediaQueryListEvent) => this.prefersDark.set(event.matches);
      const onResize = () => this.fullBleed.set(isFullBleed());
      darkQuery.addEventListener('change', onDark);
      window.addEventListener('resize', onResize);
      destroyRef.onDestroy(() => {
        darkQuery.removeEventListener('change', onDark);
        window.removeEventListener('resize', onResize);
        clearTimeout(this.leaveTimer);
        this.settleToken?.(null, { code: 'TOKEN_UNAVAILABLE' });
      });
    });
  }

  protected openPanel(byVisitor: boolean): void {
    if (this.view() !== 'ready' && this.view() !== 'unavailable') return;
    clearTimeout(this.leaveTimer);
    this.leaving.set(false);
    if (this.open()) return;
    if (this.view() === 'unavailable' && this.lastFailure?.status === 0) void this.loadAgent();
    this.focusPanel.set(byVisitor);
    this.open.set(true);
    this.post({ type: 'DIWA_ORB_RESIZE', state: 'open', ...PANEL_SIZE });
  }

  protected closePanel(byVisitor: boolean): void {
    if (!this.open() || this.leaving()) return;
    this.restoreFocus = byVisitor;
    this.leaving.set(true);
    this.leaveTimer = setTimeout(() => {
      this.leaving.set(false);
      this.open.set(false);
      if (this.restoreFocus) requestAnimationFrame(() => this.launcherButton()?.nativeElement.focus());
    }, LEAVE_MS);
  }

  protected startConversation(): void {
    this.client.start({ auth: this.auth, expectGreeting: !!this.agent()?.voice.speakGreeting });
  }

  /** Session token for the start message, renewed through the host page when (nearly) expired. */
  private readonly auth = async (): Promise<VoiceStartAuth> => {
    let token = this.token();
    const expires = token ? tokenExpiry(token) : null;
    if (!token || (expires !== null && expires - Date.now() < TOKEN_MARGIN_MS)) token = await this.requestToken();
    return { token };
  };

  private onHostMessage(message: HostToWidgetMessage): void {
    switch (message.type) {
      case 'DIWA_ORB_OPEN':
        this.openPanel(false);
        break;
      case 'DIWA_ORB_CLOSE':
        this.closePanel(false);
        break;
      case 'DIWA_ORB_TOKEN':
        if (typeof message.token === 'string' && message.token) {
          this.token.set(message.token);
          this.settleToken?.(message.token);
        }
        break;
      case 'DIWA_ORB_ERROR':
        this.settleToken?.(null, {
          code: typeof message.code === 'string' ? message.code : 'TOKEN_UNAVAILABLE',
          message: typeof message.message === 'string' ? message.message : undefined,
        });
        break;
    }
  }

  /** Asks the loader to create a fresh session; concurrent callers share one request. */
  private requestToken(): Promise<string> {
    if (!this.tokenRequest) {
      this.tokenRequest = new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => this.settleToken?.(null, { code: 'TOKEN_UNAVAILABLE' }), TOKEN_TIMEOUT_MS);
        this.settleToken = (token, error) => {
          clearTimeout(timer);
          this.tokenRequest = null;
          this.settleToken = undefined;
          if (token) resolve(token);
          else reject(error ?? { code: 'TOKEN_UNAVAILABLE' });
        };
      });
      this.post({ type: 'DIWA_ORB_TOKEN_REQUEST' });
    }
    return this.tokenRequest;
  }

  private async loadAgent(retried = false): Promise<void> {
    const token = this.token();
    if (!token) return;
    try {
      const agent = await this.api.sessionAgent(token);
      this.agent.set(agent);
      this.lastFailure = null;
      this.loadIssue.set(agent.voice?.enabled ? null : voiceIssue('VOICE_DISABLED'));
      this.view.set(agent.voice?.enabled ? 'ready' : 'unavailable');
    } catch (error) {
      const failure = toApiFailure(error);
      if (failure.status === 401 && !retried) {
        try {
          await this.requestToken();
          return this.loadAgent(true);
        } catch {
          /* fall through to the unavailable state */
        }
      }
      this.lastFailure = failure;
      this.loadIssue.set(issueForLoad(failure));
      this.view.set('unavailable');
    }
  }

  private reportLauncherSize(el: HTMLElement): void {
    if (this.open()) return;
    const rect = el.getBoundingClientRect();
    const size = { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
    if (!this.readySent) {
      this.readySent = true;
      this.post({ type: 'DIWA_ORB_READY', ...size });
    } else {
      this.post({ type: 'DIWA_ORB_RESIZE', state: 'closed', ...size });
    }
  }

  private post(message: WidgetToHostMessage): void {
    if (this.params.parentOrigin) this.bridge.post(message, this.params.parentOrigin);
  }
}

/** Phones get a full-screen panel (the loader makes the iframe cover the viewport there). */
function isFullBleed(): boolean {
  return window.innerWidth <= 480 && window.screen.width <= 480;
}

function issueForLoad(failure: ApiFailure): VoiceIssue {
  if (failure.status === 0) {
    return {
      code: 'CONNECT_FAILED',
      kind: 'error',
      title: 'Can’t reach the assistant',
      detail: 'Check your connection, then close and reopen this panel to try again.',
    };
  }
  if (failure.status === 401) return voiceIssue('TOKEN_UNAVAILABLE');
  return voiceIssue(failure.code ?? 'AGENT_UNAVAILABLE', failure.message);
}
