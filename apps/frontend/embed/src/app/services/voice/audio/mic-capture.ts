import { AnalyserLevel } from './audio-level';

/** One captured frame: PCM16LE mono at 16 kHz (~40 ms) and its RMS for voice-activity tracking. */
export interface MicFrame {
  pcm: ArrayBuffer;
  rms: number;
}

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  video: false,
};

/**
 * Microphone → AudioWorklet (downsample to 16 kHz PCM16) → frames, plus an AnalyserNode for the
 * orb. The AudioContext runs at the device's native rate; the worklet does the resampling.
 *
 * Create it synchronously inside the user's click so the context is allowed to start
 * (autoplay rules, iOS), then call `open()` once the microphone stream is granted.
 */
export class MicCapture {
  readonly context: AudioContext;
  private readonly analyser: AnalyserNode;
  private readonly level: AnalyserLevel;
  private readonly sink: GainNode;
  private stream?: MediaStream;
  private source?: MediaStreamAudioSourceNode;
  private worklet?: AudioWorkletNode;
  private closed = false;

  constructor(private readonly onFrame: (frame: MicFrame) => void) {
    this.context = new AudioContext({ latencyHint: 'interactive' });
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.2;
    this.level = new AnalyserLevel(this.analyser);
    // Silent sink: keeps the analyser and worklet pulled by the graph in every browser.
    this.sink = this.context.createGain();
    this.sink.gain.value = 0;
    this.sink.connect(this.context.destination);
    void this.context.resume().catch(() => undefined);
  }

  async open(stream: MediaStream, workletUrl: string): Promise<void> {
    this.stream = stream;
    await this.context.audioWorklet.addModule(workletUrl);
    if (this.closed) return;
    this.source = this.context.createMediaStreamSource(stream);
    this.worklet = new AudioWorkletNode(this.context, 'pcm-recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
      processorOptions: { targetRate: 16000, frameMs: 40 },
    });
    this.worklet.port.onmessage = (event: MessageEvent<MicFrame>) => {
      if (!this.closed && event.data?.pcm) this.onFrame(event.data);
    };
    this.source.connect(this.analyser);
    this.analyser.connect(this.sink);
    this.source.connect(this.worklet);
    this.worklet.connect(this.sink);
    if (this.context.state !== 'running') await this.context.resume();
  }

  /** Muting disables the track: the browser then delivers silence and the meter drops to zero. */
  setMuted(muted: boolean): void {
    this.stream?.getAudioTracks().forEach((track) => (track.enabled = !muted));
  }

  /** The microphone's name, as the browser's settings show it. */
  get label(): string {
    return this.stream?.getAudioTracks()[0]?.label ?? '';
  }

  /** Input level 0–1 for the orb. */
  inputLevel(): number {
    return this.closed ? 0 : this.level.read();
  }

  /** Fires when the microphone disappears (unplugged, revoked permission, OS-level stop). */
  onTrackEnded(callback: () => void): void {
    this.stream?.getAudioTracks().forEach((track) => track.addEventListener('ended', callback, { once: true }));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.worklet) {
      this.worklet.port.onmessage = null;
      this.worklet.port.postMessage('stop');
      this.worklet.disconnect();
    }
    this.source?.disconnect();
    this.analyser.disconnect();
    this.sink.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.context.close().catch(() => undefined);
  }
}
