interface DeviceMotionEventWithPermission extends DeviceMotionEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface StepWalkOptions {
  /** Umbral de aceleración neta sobre gravedad (m/s²) para considerar un paso real */
  threshold?: number;
  /** Intervalo mínimo entre pasos detectados (ms) para evitar rebotes */
  cooldownMs?: number;
  onStep: (stepCount: number) => void;
}

/**
 * StepWalkDetector — Detector ligero de pasos reales mediante acelerómetro móvil.
 *
 * Permite avanzar hacia el Portal AR y caminar entre las salas del museo dando
 * pasos físicos con el celular en mano (compatible con iOS Safari y Android).
 */
export class StepWalkDetector {
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly onStep: (stepCount: number) => void;

  private enabled = false;
  private baselineMag = 9.81;
  private initializedBaseline = false;
  private lastStepMs = -Infinity;
  private stepCount = 0;

  constructor(options: StepWalkOptions) {
    this.threshold = options.threshold ?? 1.85;
    this.cooldownMs = options.cooldownMs ?? 480;
    this.onStep = options.onStep;
  }

  public static isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getStepCount(): number {
    return this.stepCount;
  }

  public resetSteps(): void {
    this.stepCount = 0;
  }

  public async enable(): Promise<boolean> {
    if (this.enabled) return true;
    if (!StepWalkDetector.isSupported()) return false;

    const ctor = window.DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
    if (typeof ctor.requestPermission === 'function') {
      try {
        const perm = await ctor.requestPermission();
        if (perm !== 'granted') return false;
      } catch {
        return false;
      }
    }

    this.initializedBaseline = false;
    this.lastStepMs = -Infinity;
    this.enabled = true;
    window.addEventListener('devicemotion', this.handleMotion, true);
    return true;
  }

  public disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    window.removeEventListener('devicemotion', this.handleMotion, true);
  }

  /**
   * Procesa una muestra de aceleración (incluyendo gravedad) en m/s².
   * Método puro testable sin hardware móvil real.
   */
  public processAcceleration(ax: number, ay: number, az: number, nowMs: number): boolean {
    const mag = Math.hypot(ax, ay, az);
    if (!Number.isFinite(mag)) return false;

    if (!this.initializedBaseline) {
      this.baselineMag = mag;
      this.initializedBaseline = true;
      return false;
    }

    const delta = mag - this.baselineMag;
    // Filtro paso-bajo para seguir orientación lenta de la gravedad
    this.baselineMag = this.baselineMag * 0.9 + mag * 0.1;

    if (delta >= this.threshold && nowMs - this.lastStepMs >= this.cooldownMs) {
      this.lastStepMs = nowMs;
      this.stepCount += 1;
      this.onStep(this.stepCount);
      return true;
    }

    return false;
  }

  public triggerManualStep(): void {
    this.stepCount += 1;
    this.onStep(this.stepCount);
  }

  public dispose(): void {
    this.disable();
  }

  private readonly handleMotion = (ev: DeviceMotionEvent): void => {
    if (!this.enabled) return;
    const acc = ev.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null || acc.z === null) return;
    this.processAcceleration(acc.x, acc.y, acc.z, performance.now());
  };
}
