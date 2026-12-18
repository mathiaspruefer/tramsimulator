/**
 * Lightweight synthesized classic European metallic tram warning bell using Web Audio API.
 * Zero external audio assets required; initializes lazily on user interaction to comply
 * with browser autoplay policies.
 */
export class TramBellAudio {
  private audioCtx: AudioContext | null = null;

  public ring(): void {
    if (typeof window === 'undefined') {
      return;
    }

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      return;
    }

    if (!this.audioCtx) {
      this.audioCtx = new AudioCtxCtor();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }

    const now = this.audioCtx.currentTime;
    // Double classic "ding-ding" metallic tram bell partials
    this.triggerStrike(now, 0.22);
    this.triggerStrike(now + 0.16, 0.18);
  }

  public dispose(): void {
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
  }

  private triggerStrike(startTime: number, volume: number): void {
    if (!this.audioCtx) {
      return;
    }

    const partials = [
      { freq: 880, gain: 0.55, decay: 0.55 },
      { freq: 1765, gain: 0.3, decay: 0.38 },
      { freq: 2490, gain: 0.18, decay: 0.24 },
    ];

    for (const p of partials) {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(volume * p.gain, startTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + p.decay);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(startTime);
      osc.stop(startTime + p.decay + 0.02);
    }
  }
}
