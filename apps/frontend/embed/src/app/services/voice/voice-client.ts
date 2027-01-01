import { Injectable, OnDestroy, computed, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import type {
  AudioLevels,
  TranscriptEntry,
  TranscriptRole,
  VoiceIssue,
  VoicePhase,
  VoiceReadyMessage,
  VoiceServerMessage,
  VoiceStartAuth,
  VoiceState,
} from '../../shared/models/interface/voice.interface';
import { LiveCaptions, speechRecognition } from './live-captions';
import { MIC_CONSTRAINTS, MicCapture, type MicFrame } from './audio/mic-capture';
import { PcmPlayer } from './audio/pcm-player';
import { playCue } from './audio/sound-cues';
import { issueForClose, issueForMediaError, unsupportedReason, voiceIssue } from './voice-issues';

/** `apiUrl` with http→ws / https→wss, plus `/voice` (e.g. ws://localhost:3000/api/voice). */
export const VOICE_SOCKET_URL = environment.apiUrl.replace(/\/+$/, '').replace(/^http/i, 'ws') + '/voice';

const OUTPUT_SAMPLE_RATE = 24_000;
const FRAME_MS = 40;
/** Silence after speech before the visitor's turn is considered over (local estimate). */
const HANGOVER_MS = 650;
/** Speech shorter than this (coughs, clicks) does not trigger "Thinking…". */
const MIN_UTTERANCE_MS = 320;
const REPLY_TIMEOUT_MS = 8_000;
/** Anything below this is silence: a working microphone picks up more, even from a quiet voice. */
const HEARD_RMS = 0.0005;
/** Listening this long without hearing anything suggests the wrong microphone is in use. */
const SILENT_MIC_MS = 8_000;
const TOOL_TIMEOUT_MS = 25_000;
const READY_TIMEOUT_MS = 15_000;
/** Gap tolerated between reply chunks before "Speaking…" ends. */
const PLAYBACK_RELEASE_MS = 280;
const PING_INTERVAL_MS = 20_000;
const MAX_TRANSCRIPT_ENTRIES = 60;
/** Drop microphone frames instead of queueing seconds of stale audio on a stalled socket. */
const MAX_SOCKET_BUFFER = 512 * 1024;

export interface VoiceStartOptions {
  /** Credentials for the start message. Called after the microphone is granted. */
  auth: () => VoiceStartAuth | Promise<VoiceStartAuth>;
  /** The agent greets first: show "Thinking…" until its audio arrives. */
  expectGreeting?: boolean;
}

export interface VoiceClientHooks {
  /** Every incremental transcript piece as it arrives. */
  transcript?: (role: TranscriptRole, text: string, entryId: number) => void;
  /** The server rejected the session token as expired: fetch a new one. */
  sessionExpired?: () => void;
}

type TimerName = 'ready' | 'reply' | 'tool' | 'release';

/**
 * Browser side of a voice conversation (docs/api-contract.md §4).
 *
 * Microphone → AudioWorklet (16 kHz PCM16) → binary WebSocket frames; binary frames back
 * (24 kHz PCM16) → gapless playback; JSON events drive the transcript and the state machine.
 * Provide it per component: destroying the component tears down socket, microphone and audio.
 */
@Injectable()
export class VoiceClient implements OnDestroy {
  private readonly phaseSig = signal<VoicePhase>('idle');
  private readonly playingSig = signal(false);
  private readonly awaitingReplySig = signal(false);
  private readonly toolSig = signal(false);
  private readonly userSpeakingSig = signal(false);
  private readonly mutedSig = signal(false);
  private readonly transcriptSig = signal<TranscriptEntry[]>([]);
  private readonly issueSig = signal<VoiceIssue | null>(null);
  private readonly noticeSig = signal<string | null>(null);
  private readonly agentNameSig = signal<string | null>(null);
  private readonly showTranscriptSig = signal<boolean | null>(null);
  private readonly secondsLeftSig = signal<number | null>(null);
  private readonly announcementSig = signal('');
  private readonly conversationIdSig = signal<string | null>(null);
  private readonly captionSig = signal('');

  readonly phase = this.phaseSig.asReadonly();
  readonly muted = this.mutedSig.asReadonly();
  readonly transcript = this.transcriptSig.asReadonly();
  /** What the visitor is saying right now (browser caption), until Gemini transcribes the turn. */
  readonly caption = this.captionSig.asReadonly();
  /** Server conversation of the latest voice session (the chat thread continues it). */
  readonly conversationId = this.conversationIdSig.asReadonly();
  readonly issue = this.issueSig.asReadonly();
  readonly notice = this.noticeSig.asReadonly();
  /** Display name from the `ready` message. */
  readonly agentName = this.agentNameSig.asReadonly();
  /** `showTranscript` from the `ready` message (null before the first session). */
  readonly showTranscript = this.showTranscriptSig.asReadonly();
  readonly secondsLeft = this.secondsLeftSig.asReadonly();
  readonly toolActive = this.toolSig.asReadonly();
  /** Short screen-reader announcements for meaningful changes only. */
  readonly announcement = this.announcementSig.asReadonly();

  readonly state = computed<VoiceState>(() => {
    const phase = this.phaseSig();
    if (phase !== 'connected') return phase;
    if (this.playingSig()) return 'speaking';
    if (this.toolSig() || this.awaitingReplySig()) return 'processing';
    return 'listening';
  });

  /** Real amplitude for the orb, read every animation frame. */
  readonly levels = (): AudioLevels => ({
    input: this.mic?.inputLevel() ?? 0,
    output: this.player?.outputLevel() ?? 0,
  });

  hooks: VoiceClientHooks = {};

  private ws?: WebSocket;
  private mic?: MicCapture;
  private player?: PcmPlayer;
  private captions?: LiveCaptions;
  /** Incremented whenever a session ends; callbacks from older sessions are ignored. */
  private run = 0;
  private streaming = false;
  private pendingIssue: VoiceIssue | null = null;
  private closedReason: string | null = null;
  private readonly timers = new Map<TimerName, ReturnType<typeof setTimeout>>();
  private pingTimer?: ReturnType<typeof setInterval>;
  private countdownTimer?: ReturnType<typeof setInterval>;
  private stopConnectingCue?: () => void;
  private announceFlip = false;

  // Local voice-activity estimate (only used to show "Thinking…" sooner).
  private noiseFloor = 0.01;
  private voiceFrames = 0;
  private silenceMs = 0;
  private utteranceMs = 0;

  /** How long the call has listened without hearing anything; null once it has. */
  private unheardMs: number | null = 0;
  private silentNotice: string | null = null;

  private nextEntryId = 1;
  private turnUserId: number | null = null;
  private turnAssistantId: number | null = null;
  /** A typed message has not been answered yet: keep "Thinking…" while the reply it cut short winds up. */
  private typedPending = false;

  private readonly onPageHide = () => this.stop();

  constructor() {
    window.addEventListener('pagehide', this.onPageHide);
  }

  /**
   * Starts a conversation. Call it directly from the click handler: the audio contexts are
   * created synchronously so autoplay rules (iOS in particular) let them run.
   */
  start(options: VoiceStartOptions): void {
    const phase = this.phaseSig();
    if (phase === 'connecting' || phase === 'connected') return;
    const unsupported = unsupportedReason();
    if (unsupported) {
      this.finish(voiceIssue(unsupported));
      return;
    }

    const run = ++this.run;
    this.resetSessionState();
    this.phaseSig.set('connecting');
    this.announce('Connecting.');
    try {
      this.player = new PcmPlayer(OUTPUT_SAMPLE_RATE, (playing) => this.onPlayback(playing));
      this.mic = new MicCapture((frame) => this.onMicFrame(frame));
    } catch {
      this.teardown();
      this.finish(voiceIssue('AUDIO_FAILED'));
      return;
    }
    setAudioSession('play-and-record');
    void this.connect(run, options);
  }

  /** Ends the conversation on the visitor's request. */
  stop(): void {
    const phase = this.phaseSig();
    if (phase !== 'connecting' && phase !== 'connected') return;
    this.run++;
    this.sendJson({ type: 'stop' });
    this.teardown();
    this.finish(null);
  }

  /**
   * Sends a typed message into the running conversation; the agent answers it aloud. The server
   * decides whether it cuts the agent short. Returns false when nothing was sent.
   */
  sendText(text: string): boolean {
    const message = text.trim();
    if (!message || this.phaseSig() !== 'connected' || this.ws?.readyState !== WebSocket.OPEN) return false;
    const entry: TranscriptEntry = { id: this.nextEntryId++, role: 'user', text: message, final: true, interrupted: false, typed: true };
    this.transcriptSig.update((entries) => [...entries.slice(-(MAX_TRANSCRIPT_ENTRIES - 1)), entry]);
    this.sendJson({ type: 'text', text: message });
    this.typedPending = true;
    this.expectReply();
    return true;
  }

  setMuted(muted: boolean): void {
    if (this.phaseSig() !== 'connected') return;
    this.mutedSig.set(muted);
    this.mic?.setMuted(muted);
    this.syncCaptions();
    if (muted) {
      this.sendJson({ type: 'end-audio' });
      this.userSpeakingSig.set(false);
    }
    this.announce(muted ? 'Microphone muted.' : 'Microphone on.');
  }

  toggleMute(): void {
    this.setMuted(!this.mutedSig());
  }

  /** Clears a finished conversation's issue (e.g. once a fresh token arrived). */
  clearIssue(): void {
    if (this.phaseSig() === 'error' || this.phaseSig() === 'disconnected') {
      this.issueSig.set(null);
      this.phaseSig.set('idle');
    }
  }

  ngOnDestroy(): void {
    window.removeEventListener('pagehide', this.onPageHide);
    this.run++;
    this.sendJson({ type: 'stop' });
    this.teardown();
  }

  // ---------------------------------------------------------------- connection

  private async connect(run: number, options: VoiceStartOptions): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    } catch (error) {
      const issue = await issueForMediaError(error);
      if (run === this.run) this.fail(issue);
      return;
    }
    if (run !== this.run || !this.mic) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    try {
      await this.mic.open(stream, new URL('worklets/pcm-recorder.worklet.js', document.baseURI).href);
    } catch {
      if (run === this.run) this.fail(voiceIssue('AUDIO_FAILED'));
      return;
    }
    if (run !== this.run) return;
    this.mic.onTrackEnded(() => {
      if (run === this.run) this.endWith(voiceIssue('MIC_LOST'));
    });

    let auth: VoiceStartAuth;
    try {
      auth = await options.auth();
    } catch (error) {
      if (run === this.run) this.fail(issueFromUnknown(error, 'TOKEN_UNAVAILABLE'));
      return;
    }
    if (run !== this.run) return;

    if (this.player) {
      void playCue(this.player, 'connecting').then((stopCue) => {
        if (run === this.run && this.phaseSig() === 'connecting') this.stopConnectingCue = stopCue;
        else stopCue();
      });
    }
    this.openSocket(run, auth, options);
  }

  private openSocket(run: number, auth: VoiceStartAuth, options: VoiceStartOptions): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(VOICE_SOCKET_URL);
    } catch {
      this.fail(voiceIssue('CONNECT_FAILED'));
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    let opened = false;

    ws.onopen = () => {
      if (run !== this.run) return;
      opened = true;
      ws.send(JSON.stringify({ type: 'start', ...auth }));
      this.setTimer('ready', READY_TIMEOUT_MS, () => this.endWith(voiceIssue('START_TIMEOUT')));
    };
    ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      if (run !== this.run) return;
      if (typeof event.data === 'string') this.onJson(event.data, options);
      else if (event.data instanceof ArrayBuffer) this.onAudio(event.data);
    };
    ws.onclose = (event) => {
      if (run !== this.run) return;
      const issue =
        this.pendingIssue ??
        (this.closedReason && opened && event.code === 1011
          ? { ...voiceIssue('ENDED'), detail: this.closedReason }
          : issueForClose(event.code, opened, this.closedReason ?? undefined));
      this.run++;
      this.teardown();
      this.finish(issue);
    };
  }

  private onJson(raw: string, options: VoiceStartOptions): void {
    let message: VoiceServerMessage;
    try {
      message = JSON.parse(raw) as VoiceServerMessage;
    } catch {
      return;
    }
    switch (message.type) {
      case 'ready':
        this.onReady(message, options);
        break;
      case 'transcript':
        this.appendTranscript(message.role, message.text);
        break;
      case 'interrupted':
        this.onInterrupted();
        break;
      case 'turn-complete':
        this.captions?.reset();
        this.finishTurn(false);
        this.stopExpectingReply();
        this.toolSig.set(false);
        this.clearTimer('tool');
        break;
      case 'tool':
        this.toolSig.set(true);
        this.setTimer('tool', TOOL_TIMEOUT_MS, () => this.toolSig.set(false));
        break;
      case 'error':
        this.onServerError(message.code, message.message);
        break;
      case 'closed':
        this.closedReason = message.reason || null;
        break;
    }
  }

  private onReady(message: VoiceReadyMessage, options: VoiceStartOptions): void {
    this.clearTimer('ready');
    this.phaseSig.set('connected');
    this.conversationIdSig.set(message.conversationId || null);
    this.agentNameSig.set(message.agent?.name || null);
    this.showTranscriptSig.set(typeof message.showTranscript === 'boolean' ? message.showTranscript : null);
    this.startCountdown(message.maxSessionSeconds);
    this.streaming = true;
    this.stopConnectingCue?.();
    this.stopConnectingCue = undefined;
    if (this.player) void playCue(this.player, 'connected');
    this.pingTimer = setInterval(() => this.sendJson({ type: 'ping' }), PING_INTERVAL_MS);
    this.startCaptions(message.showTranscript !== false);
    if (options.expectGreeting) this.expectReply();
    this.announce('Connected. Listening.');
  }

  private onServerError(code: string, message: string): void {
    if (code === 'SESSION_ENDING') {
      this.noticeSig.set('This conversation will end shortly.');
      return;
    }
    const issue = voiceIssue(code, message);
    if (code === 'SESSION_EXPIRED') this.hooks.sessionExpired?.();
    // Most errors are followed by the server closing the socket; the close handler shows them.
    this.pendingIssue = issue;
    if (code === 'UPSTREAM' && this.phaseSig() === 'connected') this.noticeSig.set(issue.detail);
  }

  // ---------------------------------------------------------------- audio

  private onMicFrame(frame: MicFrame): void {
    if (!this.streaming) return;
    this.trackActivity(frame.rms);
    if (this.mutedSig()) return;
    this.checkMicrophone(frame.rms);
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < MAX_SOCKET_BUFFER) ws.send(frame.pcm);
  }

  /** A virtual or switched-off microphone sends pure silence: say so, instead of listening forever. */
  private checkMicrophone(rms: number): void {
    if (this.unheardMs === null) return;
    if (rms >= HEARD_RMS) {
      this.unheardMs = null;
      if (this.silentNotice && this.noticeSig() === this.silentNotice) this.noticeSig.set(null);
      return;
    }
    if (this.silentNotice || this.state() !== 'listening') return;
    this.unheardMs += FRAME_MS;
    if (this.unheardMs < SILENT_MIC_MS) return;
    const name = this.mic?.label;
    this.silentNotice = `I can't hear you. ${name ? `Your browser is using "${name}", which` : 'Your microphone'} is silent. Choose another microphone in your browser's settings, then start again.`;
    this.noticeSig.set(this.silentNotice);
    this.announce(this.silentNotice);
  }

  private onAudio(data: ArrayBuffer): void {
    if (this.phaseSig() !== 'connected' || !this.player) return;
    this.player.enqueue(data);
    this.typedPending = false;
    this.stopExpectingReply();
    this.toolSig.set(false);
    this.clearTimer('tool');
  }

  private onPlayback(playing: boolean): void {
    if (playing) {
      this.clearTimer('release');
      this.setPlaying(true);
    } else {
      this.setTimer('release', PLAYBACK_RELEASE_MS, () => this.setPlaying(false));
    }
  }

  private setPlaying(playing: boolean): void {
    this.playingSig.set(playing);
    this.syncCaptions();
  }

  private onInterrupted(): void {
    this.player?.interrupt();
    this.clearTimer('release');
    this.setPlaying(false);
    this.stopExpectingReply();
    this.finishTurn(true);
  }

  /**
   * Estimates when the visitor stops talking (energy drop + hangover) so the orb can switch to
   * "Thinking…" before the reply arrives. The server's VAD still decides the actual turns.
   */
  private trackActivity(rms: number): void {
    if (this.mutedSig() || this.playingSig()) {
      // Muted, or the assistant is talking (residual echo): don't infer visitor turns.
      this.voiceFrames = 0;
      this.utteranceMs = 0;
      if (this.userSpeakingSig()) this.userSpeakingSig.set(false);
      return;
    }
    const threshold = Math.max(0.012, this.noiseFloor * 2.6);
    const voiced = rms > threshold;
    // The floor follows quiet input closely and rises only very slowly while someone talks.
    const rate = voiced ? 0.002 : rms < this.noiseFloor ? 0.25 : 0.05;
    this.noiseFloor += (rms - this.noiseFloor) * rate;

    if (voiced) {
      this.voiceFrames++;
      this.silenceMs = 0;
      if (this.voiceFrames >= 3 && !this.userSpeakingSig()) {
        this.userSpeakingSig.set(true);
        this.utteranceMs = 0;
        this.awaitingReplySig.set(false);
        this.clearTimer('reply');
      }
      if (this.userSpeakingSig()) this.utteranceMs += FRAME_MS;
      return;
    }
    this.voiceFrames = 0;
    if (!this.userSpeakingSig()) return;
    this.silenceMs += FRAME_MS;
    if (this.silenceMs >= HANGOVER_MS) {
      this.userSpeakingSig.set(false);
      if (this.utteranceMs >= MIN_UTTERANCE_MS) this.expectReply();
    }
  }

  private expectReply(): void {
    this.awaitingReplySig.set(true);
    this.setTimer('reply', REPLY_TIMEOUT_MS, () => {
      this.typedPending = false;
      this.awaitingReplySig.set(false);
    });
  }

  private stopExpectingReply(): void {
    if (this.typedPending) return;
    this.awaitingReplySig.set(false);
    this.clearTimer('reply');
  }

  // ---------------------------------------------------------------- live captions

  /**
   * Shows the visitor's words while they talk (desktop browsers with speech recognition, and
   * only when transcripts are shown). Without it, their words appear once Gemini sends them.
   */
  private startCaptions(showText: boolean): void {
    const Recognition = showText ? speechRecognition() : null;
    if (!Recognition) return;
    this.captions = new LiveCaptions(Recognition, navigator.language || 'en-US', (text) => this.captionSig.set(text));
    this.captions.start();
    this.syncCaptions();
  }

  /** Captions pause while the agent speaks (its voice would be captioned) or the mic is muted. */
  private syncCaptions(): void {
    this.captions?.setPaused(this.mutedSig() || this.playingSig());
  }

  // ---------------------------------------------------------------- transcript

  private appendTranscript(role: TranscriptRole, text: string): void {
    if (!text) return;
    // Gemini's transcript of the visitor's turn is the accurate one: it replaces the caption.
    if (role === 'user') this.captions?.reset();
    if (role === 'user' && this.turnAssistantId === null && !this.userSpeakingSig() && !this.playingSig()) {
      this.expectReply();
    }
    const currentId = role === 'user' ? this.turnUserId : this.turnAssistantId;
    let entryId: number;
    if (currentId !== null) {
      entryId = currentId;
      this.transcriptSig.update((entries) => entries.map((e) => (e.id === currentId ? { ...e, text: e.text + text } : e)));
    } else {
      entryId = this.nextEntryId++;
      const entry: TranscriptEntry = { id: entryId, role, text, final: false, interrupted: false };
      const assistantId = this.turnAssistantId;
      this.transcriptSig.update((entries) => {
        const next = entries.slice(-(MAX_TRANSCRIPT_ENTRIES - 1));
        // Input transcription can lag behind the reply: keep the visitor's words first.
        const at = role === 'user' && assistantId !== null ? next.findIndex((e) => e.id === assistantId) : -1;
        if (at >= 0) next.splice(at, 0, entry);
        else next.push(entry);
        return next;
      });
      if (role === 'user') this.turnUserId = entryId;
      else this.turnAssistantId = entryId;
    }
    this.hooks.transcript?.(role, text, entryId);
  }

  private finishTurn(interrupted: boolean): void {
    const userId = this.turnUserId;
    const assistantId = this.turnAssistantId;
    this.turnUserId = null;
    this.turnAssistantId = null;
    if (userId === null && assistantId === null) return;
    this.transcriptSig.update((entries) =>
      entries.map((e) =>
        e.id === userId || e.id === assistantId
          ? { ...e, final: true, interrupted: e.interrupted || (interrupted && e.id === assistantId) }
          : e,
      ),
    );
  }

  // ---------------------------------------------------------------- lifecycle helpers

  private startCountdown(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const endsAt = Date.now() + seconds * 1000;
    const warned = new Set<number>();
    const tick = () => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      this.secondsLeftSig.set(left);
      for (const mark of [60, 15]) {
        if (left <= mark && seconds > mark && !warned.has(mark)) {
          warned.add(mark);
          this.announce(mark === 60 ? 'One minute left in this conversation.' : '15 seconds left.');
        }
      }
    };
    tick();
    this.countdownTimer = setInterval(tick, 1000);
  }

  private resetSessionState(): void {
    this.issueSig.set(null);
    this.noticeSig.set(null);
    this.pendingIssue = null;
    this.closedReason = null;
    this.mutedSig.set(false);
    this.transcriptSig.set([]);
    this.turnUserId = null;
    this.turnAssistantId = null;
    this.typedPending = false;
    this.noiseFloor = 0.01;
    this.voiceFrames = 0;
    this.silenceMs = 0;
    this.utteranceMs = 0;
    this.unheardMs = 0;
    this.silentNotice = null;
  }

  /** Fails during setup: release everything and show the issue. */
  private fail(issue: VoiceIssue): void {
    this.run++;
    this.teardown();
    this.finish(issue);
  }

  /** Ends a live session for a client-side reason. */
  private endWith(issue: VoiceIssue): void {
    this.run++;
    this.sendJson({ type: 'stop' });
    this.teardown();
    this.finish(issue);
  }

  private finish(issue: VoiceIssue | null): void {
    this.issueSig.set(issue);
    this.phaseSig.set(issue ? (issue.kind === 'ended' ? 'disconnected' : 'error') : 'idle');
    this.announce(issue ? `${issue.title}. ${issue.detail}` : 'Conversation ended.');
  }

  /** Releases socket, microphone, worklet, audio contexts and timers. Idempotent. */
  private teardown(): void {
    this.streaming = false;
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
    clearInterval(this.pingTimer);
    clearInterval(this.countdownTimer);
    this.stopConnectingCue?.();
    this.stopConnectingCue = undefined;

    const ws = this.ws;
    this.ws = undefined;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) {
        try {
          ws.close(1000, 'client closed');
        } catch {
          /* already closing */
        }
      }
    }
    this.captions?.stop();
    this.captions = undefined;
    this.captionSig.set('');
    this.mic?.close();
    this.mic = undefined;
    this.player?.close();
    this.player = undefined;

    this.finishTurn(false);
    this.playingSig.set(false);
    this.awaitingReplySig.set(false);
    this.toolSig.set(false);
    this.userSpeakingSig.set(false);
    this.secondsLeftSig.set(null);
    this.mutedSig.set(false);
    setAudioSession('auto');
  }

  private sendJson(payload: Record<string, unknown>): void {
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  }

  private setTimer(name: TimerName, ms: number, fn: () => void): void {
    this.clearTimer(name);
    this.timers.set(
      name,
      setTimeout(() => {
        this.timers.delete(name);
        fn();
      }, ms),
    );
  }

  private clearTimer(name: TimerName): void {
    const timer = this.timers.get(name);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(name);
  }

  private announce(text: string): void {
    // A trailing zero-width space makes repeated messages announce again.
    this.announceFlip = !this.announceFlip;
    this.announcementSig.set(this.announceFlip ? text : text + '​');
  }
}

/** Safari 16.4+ Audio Session API: keep playback on the loudspeaker while the mic is open. */
function setAudioSession(type: 'play-and-record' | 'auto'): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    /* unsupported value */
  }
}

function issueFromUnknown(error: unknown, fallback: string): VoiceIssue {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    const message = 'message' in error && typeof error.message === 'string' ? error.message : undefined;
    return voiceIssue(error.code, message);
  }
  return voiceIssue(fallback);
}
