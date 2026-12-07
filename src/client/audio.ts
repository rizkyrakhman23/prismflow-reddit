/**
 * Zero-dependency Web Audio API pentatonic glass-marimba synthesizer
 * Gives tactile crystalline feedback on mirror placement, crystal ignition, and victory.
 */

const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

class PrismAudio {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(freq: number, duration: number, type: OscillatorType = 'sine', gainPeak = 0.08, delay = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playPlace(): void {
    this.playTone(659.25, 0.14, 'triangle', 0.07);
    this.playTone(987.77, 0.12, 'sine', 0.04, 0.02);
  }

  playRotate(): void {
    this.playTone(783.99, 0.11, 'sine', 0.06);
  }

  playClear(): void {
    this.playTone(392.0, 0.12, 'sine', 0.05);
  }

  playCrystalLit(index: number): void {
    const freq = PENTATONIC_HZ[index % PENTATONIC_HZ.length] ?? 659.25;
    this.playTone(freq, 0.32, 'sine', 0.09);
    this.playTone(freq * 1.5, 0.25, 'triangle', 0.04, 0.03);
  }

  playVictoryChord(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      this.playTone(freq, 0.55, 'sine', 0.08, idx * 0.075);
    });
  }
}

export const prismAudio = new PrismAudio();
