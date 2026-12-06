import {
  LiveCaptions,
  captionText,
  type SpeechRecognitionCtor,
} from './live-captions';

type Result = { 0: { transcript: string }; length: 1; isFinal: boolean };

/** Stands in for the browser recognizer: tests decide what it "hears". */
class FakeRecognition {
  static last: FakeRecognition;
  continuous = false;
  interimResults = false;
  lang = '';
  onresult:
    | ((event: { resultIndex: number; results: ArrayLike<Result> }) => void)
    | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  starts = 0;
  aborted = false;
  private results: Result[] = [];

  constructor() {
    FakeRecognition.last = this;
  }

  start(): void {
    this.starts++;
  }

  abort(): void {
    this.aborted = true;
  }

  hear(index: number, transcript: string, isFinal = false): void {
    this.results[index] = { 0: { transcript }, length: 1, isFinal };
    this.onresult?.({ resultIndex: index, results: this.results });
  }

  /** The browser stops recognising (silence, time limit): its result list starts over. */
  end(): void {
    this.results = [];
    this.onend?.();
  }
}

function setup() {
  const shown: string[] = [];
  const captions = new LiveCaptions(
    FakeRecognition as unknown as SpeechRecognitionCtor,
    'en-US',
    (text) => shown.push(text),
  );
  captions.start();
  return {
    captions,
    shown,
    rec: FakeRecognition.last,
    latest: () => shown.at(-1) ?? '',
  };
}

describe('captionText', () => {
  const r = (transcript: string): Result => ({
    0: { transcript },
    length: 1,
    isFinal: false,
  });

  it('joins the phrases heard from the given index, one space apart', () => {
    expect(
      captionText([r('old'), r('hello there'), r(' how are you ')], 1),
    ).toBe('hello there how are you');
  });

  it('is empty when nothing new was heard', () => {
    expect(captionText([r('old')], 1)).toBe('');
  });
});

describe('LiveCaptions', () => {
  it('listens continuously with interim results in the given language', () => {
    const { rec } = setup();
    expect(rec.starts).toBe(1);
    expect(rec.continuous).toBe(true);
    expect(rec.interimResults).toBe(true);
    expect(rec.lang).toBe('en-US');
  });

  it('shows the words while they are still being heard', () => {
    const { rec, latest } = setup();
    rec.hear(0, 'can you');
    expect(latest()).toBe('can you');
    rec.hear(0, 'can you tell me', true);
    rec.hear(1, 'about the projects');
    expect(latest()).toBe('can you tell me about the projects');
  });

  it('starts a fresh caption after a reset, ignoring the late end of the old phrase', () => {
    const { rec, captions, latest } = setup();
    rec.hear(0, 'tell me about');
    captions.reset();
    expect(latest()).toBe('');
    rec.hear(0, 'tell me about it', true);
    expect(latest()).toBe('');
    rec.hear(1, 'and the next one');
    expect(latest()).toBe('and the next one');
  });

  it('ignores what it hears while paused, such as the agent speaking', () => {
    const { rec, captions, shown, latest } = setup();
    captions.setPaused(true);
    rec.hear(0, 'echo of the agent');
    expect(shown.filter(Boolean)).toEqual([]);
    captions.setPaused(false);
    rec.hear(0, 'echo of the agent voice', true);
    expect(latest()).toBe('');
    rec.hear(1, 'my answer');
    expect(latest()).toBe('my answer');
  });

  it('keeps listening when the browser ends recognition on its own', () => {
    const { rec, latest } = setup();
    rec.hear(0, 'first');
    rec.end();
    expect(rec.starts).toBe(2);
    rec.hear(0, 'again');
    expect(latest()).toBe('again');
  });

  it('gives up and clears the caption when the browser refuses', () => {
    const { rec, latest } = setup();
    rec.hear(0, 'hello');
    rec.onerror?.({ error: 'not-allowed' });
    rec.end();
    expect(rec.starts).toBe(1);
    expect(latest()).toBe('');
  });

  it('stops restarting when recognition keeps ending without hearing anything', () => {
    const { rec } = setup();
    for (let i = 0; i < 20; i++) rec.end();
    expect(rec.starts).toBeLessThanOrEqual(6);
  });

  it('stops for good when stopped', () => {
    const { rec, captions, latest } = setup();
    rec.hear(0, 'hello');
    captions.stop();
    expect(rec.aborted).toBe(true);
    expect(latest()).toBe('');
    rec.end();
    expect(rec.starts).toBe(1);
  });
});
