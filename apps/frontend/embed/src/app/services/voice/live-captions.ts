/**
 * Live captions of the visitor's speech, from the browser's own speech recognition, so they
 * see their words while they talk. Gemini transcribes the turn only once the visitor stops;
 * that transcript is the accurate one and replaces the caption (VoiceClient calls `reset()`).
 */

interface SpeechResultList {
  readonly length: number;
  readonly [index: number]: {
    readonly length: number;
    readonly [index: number]: { readonly transcript: string };
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: { resultIndex: number; results: SpeechResultList }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/** Errors after which listening again would fail the same way. */
const FATAL_ERRORS = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  'language-not-supported',
  'bad-grammar',
]);
/** Restarts allowed in a row without hearing anything, so a broken recognizer cannot loop. */
const MAX_IDLE_RESTARTS = 5;

/**
 * The browser's recognizer, on desktop browsers only. On phones and tablets the recognizer
 * can take the microphone from the voice stream, so captions are left out there.
 */
export function speechRecognition(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  if (!ctor) return null;
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  const ua = nav.userAgent;
  const handheld =
    nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  // iPadOS reports itself as a Mac.
  const iPad = /Macintosh/.test(ua) && nav.maxTouchPoints > 1;
  return handheld || iPad ? null : ctor;
}

/** The phrases heard from `from` on, joined into one line. */
export function captionText(results: SpeechResultList, from: number): string {
  const parts: string[] = [];
  for (let i = from; i < results.length; i++) {
    const text = results[i]?.[0]?.transcript.trim();
    if (text) parts.push(text);
  }
  return parts.join(' ').replace(/\s+/g, ' ');
}

export class LiveCaptions {
  private recognition?: SpeechRecognitionLike;
  private running = false;
  private paused = false;
  /** Results before this index belong to speech already handled (or ignored). */
  private from = 0;
  /** Number of results in the latest event. */
  private seen = 0;
  private idleRestarts = 0;
  private shown = '';

  constructor(
    private readonly Recognition: SpeechRecognitionCtor,
    private readonly lang: string,
    private readonly onText: (text: string) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.listen();
  }

  /** The visitor's turn was handled: the next words start a new caption. */
  reset(): void {
    this.from = this.seen;
    this.show('');
  }

  /** While paused (agent speaking, microphone muted) nothing heard is shown, even later. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.paused = paused;
    this.reset();
  }

  stop(): void {
    this.running = false;
    const recognition = this.recognition;
    this.recognition = undefined;
    if (recognition) {
      recognition.onresult = recognition.onerror = recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        /* already stopped */
      }
    }
    this.show('');
  }

  private listen(): void {
    let recognition: SpeechRecognitionLike;
    try {
      recognition = new this.Recognition();
    } catch {
      this.stop();
      return;
    }
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = this.lang;
    recognition.onresult = (event) => {
      this.idleRestarts = 0;
      this.seen = event.results.length;
      if (this.paused) {
        this.from = this.seen;
        return;
      }
      this.show(captionText(event.results, this.from));
    };
    recognition.onerror = (event) => {
      if (FATAL_ERRORS.has(event.error)) this.stop();
    };
    // Browsers end continuous recognition after silence or a time limit: listen again.
    recognition.onend = () => {
      if (!this.running) return;
      if (++this.idleRestarts > MAX_IDLE_RESTARTS) {
        this.stop();
        return;
      }
      this.from = 0;
      this.seen = 0;
      this.show('');
      try {
        recognition.start();
      } catch {
        this.stop();
      }
    };
    this.recognition = recognition;
    try {
      recognition.start();
    } catch {
      this.stop();
    }
  }

  private show(text: string): void {
    if (text === this.shown) return;
    this.shown = text;
    this.onText(text);
  }
}
