// Angular packages are loaded uncompiled here (no Angular build), so they need the JIT compiler.
import '@angular/compiler';
import { VoiceClient } from './voice-client';

const mic = vi.hoisted(() => ({ hear: (() => undefined) as (frame: { pcm: ArrayBuffer; rms: number }) => void }));
const speaker = vi.hoisted(() => ({ play: (() => undefined) as (playing: boolean) => void }));
const player = vi.hoisted(() => ({ enqueue: vi.fn(), interrupt: vi.fn(), close: vi.fn(), outputLevel: () => 0 }));

// Microphone and speakers do not exist here; the tests play the server's side of the socket.
vi.mock('./audio/mic-capture', () => ({
  MIC_CONSTRAINTS: {},
  MicCapture: class {
    constructor(onFrame: typeof mic.hear) {
      mic.hear = onFrame;
    }
    label = 'Microphone (DroidCam Audio)';
    setMuted = () => undefined;
    open = async () => undefined;
    onTrackEnded = () => undefined;
    close = () => undefined;
  },
}));
vi.mock('./audio/pcm-player', () => ({
  PcmPlayer: class {
    constructor(_rate: number, onPlayback: typeof speaker.play) {
      speaker.play = onPlayback;
      return player;
    }
  },
}));
vi.mock('./audio/sound-cues', () => ({ playCue: async () => () => undefined }));
vi.mock('./live-captions', () => ({ speechRecognition: () => null, LiveCaptions: class {} }));
vi.mock('./voice-issues', async (original) => ({ ...(await original<object>()), unsupportedReason: () => null }));

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static last: FakeSocket;
  readyState = 1;
  bufferedAmount = 0;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  constructor() {
    FakeSocket.last = this;
  }
  send(data: string | ArrayBuffer): void {
    if (typeof data === 'string') this.sent.push(JSON.parse(data));
  }
  close(): void {
    this.readyState = 3;
  }
  receive(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

/** A client in a running call. */
async function call() {
  const voice = new VoiceClient();
  voice.start({ auth: () => ({ token: 't' }) });
  await vi.waitFor(() => expect(FakeSocket.last?.onopen).toBeTruthy());
  const socket = FakeSocket.last;
  socket.onopen?.();
  socket.receive({ type: 'ready', conversationId: 'c1', agent: { id: 'a', name: 'Angela' }, maxSessionSeconds: 60, showTranscript: true });
  return { voice, socket, lines: () => voice.transcript().map((e) => [e.role, e.text, e.final, e.interrupted, !!e.typed]) };
}

describe('VoiceClient', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
    vi.stubGlobal('document', { baseURI: 'http://localhost/' });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
    vi.stubGlobal('WebSocket', FakeSocket);
    (FakeSocket as { last?: FakeSocket }).last = undefined;
    player.interrupt.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the message to the agent and shows it as typed', async () => {
    const { voice, socket, lines } = await call();
    expect(voice.sendText('  What are your prices? ')).toBe(true);
    expect(socket.sent).toContainEqual({ type: 'text', text: 'What are your prices?' });
    expect(lines()).toEqual([['user', 'What are your prices?', true, false, true]]);
    expect(voice.state()).toBe('processing');
    voice.stop();
  });

  it('keeps thinking while the reply it cut short is wound up, until the answer is heard', async () => {
    const { voice, socket, lines } = await call();
    socket.receive({ type: 'transcript', role: 'assistant', text: 'Once upon a' });
    voice.sendText('Stop');
    socket.receive({ type: 'interrupted' });
    expect(player.interrupt).toHaveBeenCalled();
    socket.receive({ type: 'turn-complete' });
    expect(voice.state()).toBe('processing');
    socket.receive({ type: 'transcript', role: 'assistant', text: 'Sure.' });
    expect(lines()).toEqual([
      ['assistant', 'Once upon a', true, true, false],
      ['user', 'Stop', true, false, true],
      ['assistant', 'Sure.', false, false, false],
    ]);
    socket.onmessage?.({ data: new ArrayBuffer(4) });
    socket.receive({ type: 'turn-complete' });
    expect(voice.state()).toBe('listening');
    voice.stop();
  });

  it('sends nothing when there is no call or nothing was typed', async () => {
    expect(new VoiceClient().sendText('Hi')).toBe(false);
    const { voice, socket } = await call();
    expect(voice.sendText('   ')).toBe(false);
    expect(socket.sent).toEqual([{ type: 'start', token: 't' }]);
    voice.stop();
  });

  /** What the microphone delivers, in 40 ms frames. */
  const listen = (seconds: number, rms: number) => {
    for (let i = 0; i < seconds * 25; i++) mic.hear({ pcm: new ArrayBuffer(2), rms });
  };

  it('says which microphone is silent, until it hears something', async () => {
    const { voice } = await call();
    listen(7, 0);
    expect(voice.notice()).toBeNull();
    listen(2, 0);
    expect(voice.notice()).toContain('Microphone (DroidCam Audio)');
    listen(1, 0.0008);
    expect(voice.notice()).toBeNull();
    listen(30, 0);
    expect(voice.notice()).toBeNull();
    voice.stop();
  });

  it('does not call the microphone silent while the agent talks or it is muted', async () => {
    const { voice } = await call();
    speaker.play(true);
    listen(20, 0);
    speaker.play(false);
    voice.setMuted(true);
    listen(20, 0);
    expect(voice.notice()).toBeNull();
    voice.stop();
  });

  it('leaves other notices alone when it hears the visitor', async () => {
    const { voice, socket } = await call();
    socket.receive({ type: 'error', code: 'SESSION_ENDING', message: '' });
    listen(1, 0.05);
    expect(voice.notice()).toContain('end shortly');
    voice.stop();
  });
});
