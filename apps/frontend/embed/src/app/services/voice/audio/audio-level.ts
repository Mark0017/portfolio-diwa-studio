/** Reads an AnalyserNode and maps its RMS to a perceptual 0–1 level (-60 dBFS … -12 dBFS). */
export class AnalyserLevel {
  private readonly buffer: Float32Array<ArrayBuffer>;

  constructor(private readonly analyser: AnalyserNode) {
    this.buffer = new Float32Array(analyser.fftSize);
  }

  read(): number {
    this.analyser.getFloatTimeDomainData(this.buffer);
    let sum = 0;
    for (let i = 0; i < this.buffer.length; i++) sum += this.buffer[i] * this.buffer[i];
    return rmsToLevel(Math.sqrt(sum / this.buffer.length));
  }
}

export function rmsToLevel(rms: number): number {
  if (rms <= 0.001) return 0;
  const db = 20 * Math.log10(rms);
  return Math.max(0, Math.min(1, (db + 60) / 48));
}
