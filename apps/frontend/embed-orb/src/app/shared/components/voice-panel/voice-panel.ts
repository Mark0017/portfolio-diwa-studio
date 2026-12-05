import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { VoiceClient } from '../../../services/voice-client';
import { unsupportedReason, voiceIssue } from '../../../services/voice-issues';
import type { OrbAppearance } from '../../models/interface/agent.interface';
import { parseHex, readableOn, rgba } from '../../utils/color';
import { Icon, type IconName } from '../icon/icon';
import { VoiceOrb } from '../voice-orb/voice-orb';

interface PanelStatus {
  title: string;
  hint: string;
  tone: 'normal' | 'error';
}

let nextId = 0;

/**
 * The open voice panel: large orb, state label, transcript and controls. Used full-size by the
 * widget iframe and full-page by the admin playground. Drives the `VoiceClient` provided by the
 * host page; starting is delegated to the page (it owns the credentials).
 */
@Component({
  selector: 'app-voice-panel',
  imports: [VoiceOrb, Icon],
  templateUrl: './voice-panel.html',
  styleUrl: './voice-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VoicePanel {
  protected readonly client = inject(VoiceClient);

  readonly appearance = input.required<OrbAppearance>();
  readonly avatarUrl = input<string | null>(null);
  readonly subtitle = input('Voice assistant');
  /** Show a close button and treat the panel as a (non-modal) dialog. */
  readonly closable = input(false);
  /** Fill the whole screen (mobile). */
  readonly fullBleed = input(false);
  /** When set, starting is not possible and the idle labels explain why. */
  readonly blockedTitle = input<string | null>(null);
  readonly blockedDetail = input<string | null>(null);
  /** Transcript preference before the first `ready` message arrives. */
  readonly showTranscript = input(true);
  /** Move focus to the main button once rendered (when opened by the visitor). */
  readonly autofocus = input(false);

  readonly startRequested = output<void>();
  readonly closeRequested = output<void>();

  protected readonly headingId = `vp-title-${nextId++}`;
  private readonly primaryButton = viewChild<ElementRef<HTMLButtonElement>>('primaryButton');
  private readonly log = viewChild<ElementRef<HTMLOListElement>>('log');
  private readonly micBlocked = signal(false);
  private readonly unsupported = unsupportedReason();
  private stickToBottom = true;

  protected readonly name = computed(() => this.client.agentName() || this.appearance().displayName);
  protected readonly initial = computed(() => this.name().trim().charAt(0).toUpperCase() || 'A');
  protected readonly live = computed(() => {
    const phase = this.client.phase();
    return phase === 'connected' || phase === 'connecting';
  });

  protected readonly themeVars = computed(() => {
    const a = this.appearance();
    const primary = parseHex(a.primary);
    return {
      '--orb-primary': a.primary,
      '--orb-secondary': a.secondary,
      '--orb-on-primary': readableOn(primary),
      '--orb-focus': a.secondary,
      '--vp-halo': rgba(primary, a.theme === 'dark' ? 0.3 : 0.14),
    };
  });

  protected readonly status = computed<PanelStatus>(() => {
    const name = this.name();
    const issue = this.client.issue();
    switch (this.client.state()) {
      case 'connecting':
        return { title: 'Connecting…', hint: 'Allow microphone access if your browser asks.', tone: 'normal' };
      case 'listening':
        return this.client.muted()
          ? { title: 'Microphone muted', hint: `Unmute to keep talking with ${name}.`, tone: 'normal' }
          : { title: 'Listening…', hint: 'Speak whenever you’re ready.', tone: 'normal' };
      case 'processing':
        return {
          title: 'Thinking…',
          hint: this.client.toolActive() ? 'Looking that up…' : `${name} is preparing a reply.`,
          tone: 'normal',
        };
      case 'speaking':
        return { title: 'Speaking…', hint: `${name} is answering.`, tone: 'normal' };
      case 'error':
        return {
          title: issue?.title ?? 'Something went wrong',
          hint: issue?.detail ?? 'Please try again.',
          tone: 'error',
        };
      case 'disconnected':
        return { title: 'Disconnected', hint: issue?.detail ?? 'The conversation ended.', tone: 'normal' };
      default:
        return this.idleStatus(name);
    }
  });

  protected readonly startDisabled = computed(() => !this.live() && (!!this.blockedTitle() || !!this.unsupported));
  protected readonly primaryLabel = computed(() => {
    const phase = this.client.phase();
    if (phase === 'connected') return 'End conversation';
    if (phase === 'connecting') return 'Cancel';
    return phase === 'idle' ? 'Start conversation' : 'Start again';
  });
  protected readonly primaryIcon = computed<IconName>(() => {
    const phase = this.client.phase();
    if (phase === 'connected') return 'stop-fill';
    if (phase === 'connecting') return 'x-lg';
    return phase === 'idle' ? 'mic-fill' : 'arrow-clockwise';
  });

  protected readonly transcriptEnabled = computed(() => this.client.showTranscript() ?? this.showTranscript());
  protected readonly transcriptVisible = computed(() => this.transcriptEnabled() && this.client.transcript().length > 0);
  protected readonly introVisible = computed(
    () => this.client.phase() === 'idle' && !this.blockedTitle() && !this.unsupported && !this.micBlocked(),
  );

  protected readonly timerText = computed(() => {
    const left = this.client.secondsLeft();
    if (left === null) return '';
    return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  });
  protected readonly timerLabel = computed(() => {
    const left = this.client.secondsLeft() ?? 0;
    const m = Math.floor(left / 60);
    const s = left % 60;
    return `${m ? `${m} minute${m === 1 ? '' : 's'} ` : ''}${s} second${s === 1 ? '' : 's'} left`;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      if (this.autofocus()) this.primaryButton()?.nativeElement.focus({ preventScroll: true });
      void this.watchMicPermission(destroyRef);
    });

    // Keep the newest transcript line in view unless the visitor scrolled up to read.
    effect(() => {
      this.client.transcript();
      const log = this.log()?.nativeElement;
      if (!log) return;
      untracked(() => {
        if (this.stickToBottom) requestAnimationFrame(() => (log.scrollTop = log.scrollHeight));
      });
    });
  }

  protected onPrimary(): void {
    if (this.live()) this.client.stop();
    else if (!this.startDisabled()) this.startRequested.emit();
  }

  protected onEscape(): void {
    if (this.closable()) this.closeRequested.emit();
  }

  protected onLogScroll(event: Event): void {
    const el = event.target as HTMLElement;
    this.stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }

  private idleStatus(name: string): PanelStatus {
    const blocked = this.blockedTitle();
    if (blocked) return { title: blocked, hint: this.blockedDetail() ?? '', tone: 'normal' };
    if (this.unsupported) {
      const issue = voiceIssue(this.unsupported);
      return { title: issue.title, hint: issue.detail, tone: 'error' };
    }
    if (this.micBlocked()) {
      const issue = voiceIssue('PERMISSION_DENIED');
      return { title: issue.title, hint: issue.detail, tone: 'error' };
    }
    return {
      title: 'Tap to start',
      hint: this.appearance().welcomeMessage ?? `Start a conversation and talk with ${name} out loud.`,
      tone: 'normal',
    };
  }

  /** Explains a previously denied permission up front, and notices when it is re-enabled. */
  private async watchMicPermission(destroyRef: DestroyRef): Promise<void> {
    try {
      const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      const update = () => this.micBlocked.set(status.state === 'denied');
      update();
      status.addEventListener('change', update);
      destroyRef.onDestroy(() => status.removeEventListener('change', update));
    } catch {
      /* permissions API unavailable */
    }
  }
}
