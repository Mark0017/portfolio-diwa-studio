/* global AudioWorkletProcessor, registerProcessor, sampleRate */
/**
 * DIWA voice orb: microphone capture worklet.
 *
 * Runs on the audio rendering thread at the AudioContext's own rate (often 48 kHz, fixed on
 * iOS), low-pass filters, resamples to the target rate (16 kHz) and posts fixed-size frames of
 * 16-bit little-endian mono PCM to the main thread, which forwards them as binary WebSocket
 * frames. Each message: { pcm: ArrayBuffer (transferred), rms: number (0–1, for local VAD) }.
 */

/** RBJ biquad low-pass section. */
function lowpass(fs, cutoff, q) {
  const w0 = (2 * Math.PI * cutoff) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cos) / 2 / a0,
    b1: (1 - cos) / a0,
    b2: (1 - cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
    x1: 0,
    x2: 0,
    y1: 0,
    y2: 0,
  };
}

class PcmRecorderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    const targetRate = opts.targetRate || 16000;
    const frameMs = opts.frameMs || 40;

    /** Input samples advanced per output sample. */
    this.step = sampleRate / targetRate;
    this.frameSamples = Math.max(160, Math.round((targetRate * frameMs) / 1000));
    this.frame = new ArrayBuffer(this.frameSamples * 2);
    this.view = new DataView(this.frame);
    this.filled = 0;
    this.sumSquares = 0;

    /** Position of the next output sample, in input samples relative to the current block. */
    this.pos = 0;
    /** Last (filtered) sample of the previous block, index -1 for interpolation. */
    this.prev = 0;
    this.scratch = new Float32Array(128);

    // 4th-order Butterworth (two biquads) just below the target Nyquist frequency, so
    // downsampling does not fold high frequencies back into the speech band.
    this.filters =
      this.step > 1.01
        ? [lowpass(sampleRate, targetRate * 0.45, 0.5412), lowpass(sampleRate, targetRate * 0.45, 1.3066)]
        : [];

    this.running = true;
    this.port.onmessage = (event) => {
      if (event.data === 'stop') this.running = false;
    };
  }

  process(inputs) {
    if (!this.running) return false;
    const input = inputs[0];
    const channel = input && input[0];
    if (!channel || channel.length === 0) return true;

    const n = channel.length;
    if (this.scratch.length < n) this.scratch = new Float32Array(n);
    const x = this.scratch;
    const filters = this.filters;

    for (let i = 0; i < n; i++) {
      let v = channel[i];
      for (let f = 0; f < filters.length; f++) {
        const s = filters[f];
        const y = s.b0 * v + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
        s.x2 = s.x1;
        s.x1 = v;
        s.y2 = s.y1;
        s.y1 = y;
        v = y;
      }
      x[i] = v;
    }

    // Linear interpolation between neighbouring (already band-limited) samples.
    let pos = this.pos;
    while (pos < n - 1) {
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = i0 < 0 ? this.prev : x[i0];
      const b = x[i0 + 1];
      this.push(a + (b - a) * frac);
      pos += this.step;
    }
    this.pos = pos - n;
    this.prev = x[n - 1];
    return true;
  }

  push(sample) {
    const v = sample > 1 ? 1 : sample < -1 ? -1 : sample;
    this.view.setInt16(this.filled * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    this.sumSquares += v * v;
    this.filled++;
    if (this.filled === this.frameSamples) {
      const rms = Math.sqrt(this.sumSquares / this.frameSamples);
      this.port.postMessage({ pcm: this.frame, rms: rms }, [this.frame]);
      this.frame = new ArrayBuffer(this.frameSamples * 2);
      this.view = new DataView(this.frame);
      this.filled = 0;
      this.sumSquares = 0;
    }
  }
}

registerProcessor('pcm-recorder', PcmRecorderProcessor);
