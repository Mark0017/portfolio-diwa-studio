import { AnalyserLevel } from './audio-level';

/** Delay before the first chunk of a reply plays: absorbs network jitter between chunks. */
const START_LEAD = 0.09;
/** Fade applied when playback is cut (barge-in, stop) to avoid a click. */
const CUT_FADE = 0.025;

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Gapless player for the assistant's PCM16LE mono 24 kHz stream.
 *
 * Every incoming chunk becomes an AudioBuffer scheduled exactly where the previous one ends
 * (`nextStartTime`). Active sources are tracked so an interruption can stop all of them at once.
 * The context asks for 24 kHz; browsers that refuse get their default rate and resample the
 * 24 kHz buffers automatically.
 */
export class PcmPlayer {
  readonly context: AudioContext;
  private readonly gain: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly level: AnalyserLevel;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private carry: number | null = null;
  private closed = false;

  constructor(
    private readonly sampleRate: number,
    private readonly onActivity: (playing: boolean) => void,
  ) {
    let context: AudioContext;
    try {
      context = new AudioContext({ sampleRate, latencyHint: 'interactive' });
    } catch {
      context = new AudioContext({ latencyHint: 'interactive' });
    }
    this.context = context;
    this.gain = context.createGain();
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.25;
    this.level = new AnalyserLevel(this.analyser);
    this.gain.connect(this.analyser);
    this.analyser.connect(context.destination);
    void context.resume().catch(() => undefined);
  }

  get playing(): boolean {
    return this.sources.size > 0;
  }

  outputLevel(): number {
    return this.closed ? 0 : this.level.read();
  }

  enqueue(data: ArrayBuffer): void {
    if (this.closed) return;
    const samples = this.decode(data);
    if (samples.length === 0) return;
    if (this.context.state === 'suspended') void this.context.resume().catch(() => undefined);

    const buffer = this.context.createBuffer(1, samples.length, this.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain);

    const now = this.context.currentTime;
    if (this.nextStartTime < now + 0.01) this.nextStartTime = now + START_LEAD;
    source.start(this.nextStartTime);
    this.nextStartTime += buffer.duration;

    const wasIdle = this.sources.size === 0;
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      if (this.sources.delete(source) && this.sources.size === 0) this.onActivity(false);
    };
    if (wasIdle) this.onActivity(true);
  }

  /** Barge-in: stop everything that is playing or scheduled, right now, and reset the schedule. */
  interrupt(): void {
    if (this.closed) return;
    const now = this.context.currentTime;
    const gain = this.gain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + CUT_FADE);
    gain.setValueAtTime(1, now + CUT_FADE + 0.005);

    const stopped = Array.from(this.sources);
    this.sources.clear();
    for (const source of stopped) {
      source.onended = null;
      try {
        source.stop(now + CUT_FADE);
      } catch {
        /* never started */
      }
    }
    setTimeout(() => stopped.forEach((s) => s.disconnect()), (CUT_FADE + 0.05) * 1000);
    this.nextStartTime = 0;
    this.carry = null;
    if (stopped.length) this.onActivity(false);
  }

  /**
   * Short UI sound routed past the analyser so it never counts as the assistant speaking.
   * Returns a function that fades the sound out.
   */
  playCue(buffer: AudioBuffer, volume: number): () => void {
    if (this.closed) return () => undefined;
    const source = this.context.createBufferSource();
    const cueGain = this.context.createGain();
    cueGain.gain.value = volume;
    source.buffer = buffer;
    source.connect(cueGain).connect(this.context.destination);
    source.onended = () => {
      source.disconnect();
      cueGain.disconnect();
    };
    source.start();
    return () => {
      if (this.closed) return;
      const now = this.context.currentTime;
      cueGain.gain.cancelScheduledValues(now);
      cueGain.gain.setValueAtTime(cueGain.gain.value, now);
      cueGain.gain.linearRampToValueAtTime(0, now + 0.25);
      try {
        source.stop(now + 0.3);
      } catch {
        /* already stopped */
      }
    };
  }

  close(): void {
    if (this.closed) return;
    this.interrupt();
    this.closed = true;
    setTimeout(() => void this.context.close().catch(() => undefined), 80);
  }

  /** PCM16LE bytes → Float32 samples, carrying an odd trailing byte over to the next chunk. */
  private decode(data: ArrayBuffer): Float32Array<ArrayBuffer> {
    let bytes = new Uint8Array(data);
    if (this.carry !== null) {
      const merged = new Uint8Array(bytes.length + 1);
      merged[0] = this.carry;
      merged.set(bytes, 1);
      bytes = merged;
      this.carry = null;
    }
    if (bytes.length % 2 === 1) {
      this.carry = bytes[bytes.length - 1];
      bytes = bytes.subarray(0, bytes.length - 1);
    }
    const count = bytes.length >> 1;
    const out = new Float32Array(count);
    if (LITTLE_ENDIAN && bytes.byteOffset % 2 === 0) {
      const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, count);
      for (let i = 0; i < count; i++) out[i] = pcm[i] / 32768;
    } else {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < count; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    }
    return out;
  }
}
