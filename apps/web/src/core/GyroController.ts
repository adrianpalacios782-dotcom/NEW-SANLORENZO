export interface GyroDelta {
  deltaYawRad: number;
  deltaPitchRad: number;
}

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

/**
 * GyroController — Control de cámara por giroscopio móvil (Sistema Antigravedad).
 *
 * Respeta la regla de 0% GPU en reposo: aplica una banda muerta angular (> 0.15°)
 * para que, cuando el celular se sostiene quieto o descansa sobre una mesa,
 * no dispare renders innecesarios ni drene batería.
 */
export class GyroController {
  private readonly onDelta: (delta: GyroDelta) => void;
  private enabled = false;
  private lastAlpha: number | null = null;
  private lastBeta: number | null = null;
  private readonly deadzoneDeg = 0.15;

  constructor(onDelta: (delta: GyroDelta) => void) {
    this.onDelta = onDelta;
  }

  public static isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public async toggle(): Promise<boolean> {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  public async enable(): Promise<boolean> {
    if (!GyroController.isSupported()) return false;

    const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const result = await ctor.requestPermission();
        if (result !== 'granted') return false;
      } catch {
        return false;
      }
    }

    this.lastAlpha = null;
    this.lastBeta = null;
    this.enabled = true;
    window.addEventListener('deviceorientation', this.handleOrientation, true);
    return true;
  }

  public disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.lastAlpha = null;
    this.lastBeta = null;
    window.removeEventListener('deviceorientation', this.handleOrientation, true);
  }

  public dispose(): void {
    this.disable();
  }

  private readonly handleOrientation = (ev: DeviceOrientationEvent): void => {
    if (!this.enabled || ev.alpha === null || ev.beta === null) return;

    if (this.lastAlpha === null || this.lastBeta === null) {
      this.lastAlpha = ev.alpha;
      this.lastBeta = ev.beta;
      return;
    }

    // Normaliza salto 359° -> 0° en eje Z (alpha)
    let dAlpha = ev.alpha - this.lastAlpha;
    if (dAlpha > 180) dAlpha -= 360;
    if (dAlpha < -180) dAlpha += 360;

    const dBeta = ev.beta - this.lastBeta;

    // Banda muerta: evita micro-vibraciones del sensor y preserva 0 FPS en reposo
    if (Math.abs(dAlpha) < this.deadzoneDeg && Math.abs(dBeta) < this.deadzoneDeg) {
      return;
    }

    this.lastAlpha = ev.alpha;
    this.lastBeta = ev.beta;

    const degToRad = Math.PI / 180;
    this.onDelta({
      deltaYawRad: dAlpha * degToRad * 0.85,
      deltaPitchRad: dBeta * degToRad * 0.6,
    });
  };
}
