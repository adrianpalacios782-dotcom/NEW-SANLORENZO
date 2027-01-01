import type { CinematicScene } from '@visor/shared';

export type AmbientMode = CinematicScene['ambientType'];
export type FootstepSurface = 'stone' | 'wood';

/**
 * AmbientSoundEngine — Paisaje sonoro procedural con Web Audio API (0 KB de descarga).
 *
 * Sintetiza una atmósfera cálida y muy discreta detrás de la voz de Mariana:
 * - `wind` / `courtyard`: brisa filtrada suave del valle + bordón armónico grave tenue.
 * - `candle`: calidez acústica de sala interior con pulso de baja frecuencia.
 * - `cavalry`: tensión cinematográfica cálida con quinto intervalo resonante.
 *
 * Se apaga y libera por completo al cerrar la cinemática para 0% consumo en reposo.
 */
export class AmbientSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private droneOscA: OscillatorNode | null = null;
  private droneOscB: OscillatorNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private footstepBuffer: AudioBuffer | null = null;
  private muted = false;

  public static surfaceForSpace(spaceId: string): FootstepSurface {
    if (
      spaceId === 'fachada-principal' ||
      spaceId === 'patio-principal' ||
      spaceId === 'jardin-pozo'
    ) {
      return 'stone';
    }
    return 'wood';
  }

  public static ambientForSpace(spaceId: string): AmbientMode {
    if (spaceId === 'fachada-principal' || spaceId === 'balcon-mirador') return 'wind';
    if (spaceId === 'patio-principal' || spaceId === 'jardin-pozo') return 'courtyard';
    return 'candle';
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Sintetiza una pisada breve y orgánica diferenciada por superficie (0 KB de descarga):
   * - `stone`: empedrado / piedra de río en exteriores (patio, fachada, jardín).
   * - `wood`: entablado colonial de madera y sala de adobe en interiores.
   */
  public playFootstep(surface: FootstepSurface): void {
    if (this.muted || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      const ctx = this.ctx;
      const now = ctx.currentTime;

      if (!this.footstepBuffer || this.footstepBuffer.sampleRate !== ctx.sampleRate) {
        const len = Math.floor(ctx.sampleRate * 0.08);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.pow(1 - i / len, 2.2);
          ch[i] = (Math.random() * 2 - 1) * env;
        }
        this.footstepBuffer = buf;
      }

      const pitchJitter = 0.92 + Math.random() * 0.16;

      // Capa 1: textura de suela sobre piedra/madera
      const src = ctx.createBufferSource();
      src.buffer = this.footstepBuffer;
      src.playbackRate.value = pitchJitter;

      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = surface === 'stone' ? 1150 * pitchJitter : 420 * pitchJitter;
      band.Q.value = surface === 'stone' ? 1.4 : 2.1;

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(surface === 'stone' ? 0.14 : 0.09, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0008, now + (surface === 'stone' ? 0.055 : 0.075));

      src.connect(band);
      band.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      src.start(now);

      // Capa 2: golpe grave corto del talón (resonancia de tabla de madera o losa)
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      const startFreq = (surface === 'wood' ? 145 : 110) * pitchJitter;
      thud.frequency.setValueAtTime(startFreq, now);
      thud.frequency.exponentialRampToValueAtTime(48, now + 0.065);

      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(surface === 'wood' ? 0.16 : 0.1, now);
      thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.07);

      thud.connect(thudGain);
      thudGain.connect(ctx.destination);
      thud.start(now);
      thud.stop(now + 0.075);
    } catch {
      // Silencio seguro si el navegador bloquea audio
    }
  }

  public start(mode: AmbientMode): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }

      if (!this.masterGain) {
        this.buildGraph(this.ctx);
      }

      this.setMode(mode);
      this.applyGain();
    } catch {
      // Navegadores restringidos sin audio WebAudio degradan silenciosamente
    }
  }

  public setMode(mode: AmbientMode): void {
    if (!this.ctx || !this.filterNode || !this.droneOscA || !this.droneOscB) return;
    const now = this.ctx.currentTime;

    const presets: Record<AmbientMode, { cutoff: number; fA: number; fB: number }> = {
      wind: { cutoff: 420, fA: 110, fB: 164.81 }, // A2 + E3 (valle abierto)
      candle: { cutoff: 240, fA: 98, fB: 146.83 }, // G2 + D3 (sala íntima)
      cavalry: { cutoff: 580, fA: 130.81, fB: 196.0 }, // C3 + G3 (épica)
      courtyard: { cutoff: 340, fA: 110, fB: 164.81 }, // A2 + E3 (atardecer sereno)
    };

    const p = presets[mode];
    this.filterNode.frequency.setTargetAtTime(p.cutoff, now, 0.55);
    this.droneOscA.frequency.setTargetAtTime(p.fA, now, 0.6);
    this.droneOscB.frequency.setTargetAtTime(p.fB, now, 0.6);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  public stop(): void {
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.12);
    }

    const ctxToClose = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.filterNode = null;
    this.droneOscA = null;
    this.droneOscB = null;
    this.noiseSource = null;
    this.footstepBuffer = null;

    if (ctxToClose) {
      setTimeout(() => {
        void ctxToClose.close().catch(() => undefined);
      }, 260);
    }
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1. Ruido rosa suave filtrado (brisa del valle)
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.28;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;
    filter.Q.value = 0.7;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.32;

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(master);
    noise.start();

    this.noiseSource = noise;
    this.filterNode = filter;

    // 2. Acorde cálido minimalista (bordón sinusoidal muy bajo para no tapar la voz)
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.14;
    droneGain.connect(master);

    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = 110;
    oscA.connect(droneGain);
    oscA.start();

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 164.81;
    const oscBFilter = ctx.createBiquadFilter();
    oscBFilter.type = 'lowpass';
    oscBFilter.frequency.value = 260;
    oscB.connect(oscBFilter);
    oscBFilter.connect(droneGain);
    oscB.start();

    this.droneOscA = oscA;
    this.droneOscB = oscB;
  }

  private applyGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0.0001 : 0.14;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.25);
  }
}
