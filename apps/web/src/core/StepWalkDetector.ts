interface DeviceMotionEventWithPermission extends DeviceMotionEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export interface StepWalkOptions {
  /** Umbral de aceleración neta de caminata (m/s²) para considerar un paso real */
  threshold?: number;
  /** Intervalo mínimo entre pasos detectados (ms) para evitar rebotes */
  cooldownMs?: number;
  onStep: (stepCount: number) => void;
  /** Nivel normalizado (0..1) de movimiento en vivo para medidor visual del HUD AR */
  onMotionLevel?: (level01: number) => void;
  /** Se dispara la primera vez que el acelerómetro entrega lecturas reales */
  onSensorActive?: () => void;
}

/**
 * StepWalkDetector — Detector de pasos reales en interiores mediante IMU móvil.
 *
 * - Prioriza `ev.acceleration` (aceleración lineal sin gravedad) cuando el sensor
 *   la provee; hace fallback automático a `accelerationIncludingGravity` con filtro
 *   paso-bajo lento (0.975/0.025) que no absorbe la onda de la pisada a 60 Hz.
 * - Calibrado para caminar sosteniendo el celular frente al pecho (~0.95 m/s²).
 */
export class StepWalkDetector {
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly onStep: (stepCount: number) => void;
  private readonly onMotionLevel?: (level01: number) => void;
  private readonly onSensorActive?: () => void;

  private enabled = false;
  private receivedEvent = false;
  private baselineMag = 9.81;
  private initializedBaseline = false;
  private smoothedSignal = 0;
  private lastStepMs = -Infinity;
  private lastMeterMs = -Infinity;
  private stepCount = 0;

  constructor(options: StepWalkOptions) {
    this.threshold = options.threshold ?? 0.95;
    this.cooldownMs = options.cooldownMs ?? 420;
    this.onStep = options.onStep;
    this.onMotionLevel = options.onMotionLevel;
    this.onSensorActive = options.onSensorActive;
  }

  public static isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public hasReceivedEvent(): boolean {
    return this.receivedEvent;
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
    this.receivedEvent = false;
    this.smoothedSignal = 0;
    this.lastStepMs = -Infinity;
    this.lastMeterMs = -Infinity;
    this.enabled = true;
    window.addEventListener('devicemotion', this.handleMotion, true);
    return true;
  }

  public disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.receivedEvent = false;
    this.smoothedSignal = 0;
    window.removeEventListener('devicemotion', this.handleMotion, true);
  }

  /**
   * Procesa aceleración lineal pura (sin gravedad) en m/s².
   */
  public processLinearAcceleration(ax: number, ay: number, az: number, nowMs: number): boolean {
    const mag = Math.hypot(ax, ay, az);
    if (!Number.isFinite(mag)) return false;
    this.smoothedSignal = this.smoothedSignal * 0.45 + mag * 0.55;
    return this.evaluateSignal(this.smoothedSignal, nowMs);
  }

  /**
   * Procesa aceleración total (incluyendo gravedad ~9.81 m/s²).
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

    const delta = Math.abs(mag - this.baselineMag);
    // Filtro paso-bajo lento (constante ~650 ms a 60 Hz) para seguir gravedad sin comerse el paso
    this.baselineMag = this.baselineMag * 0.975 + mag * 0.025;
    this.smoothedSignal = this.smoothedSignal * 0.35 + delta * 0.65;

    return this.evaluateSignal(this.smoothedSignal, nowMs);
  }

  public triggerManualStep(): void {
    this.stepCount += 1;
    this.onMotionLevel?.(1);
    this.onStep(this.stepCount);
  }

  public dispose(): void {
    this.disable();
  }

  private evaluateSignal(signal: number, nowMs: number): boolean {
    if (this.onMotionLevel && nowMs - this.lastMeterMs >= 80) {
      this.lastMeterMs = nowMs;
      const level = Math.min(1, Math.max(0, signal / Math.max(0.4, this.threshold * 1.15)));
      this.onMotionLevel(level);
    }

    if (signal >= this.threshold && nowMs - this.lastStepMs >= this.cooldownMs) {
      this.lastStepMs = nowMs;
      this.stepCount += 1;
      this.onMotionLevel?.(1);
      this.onStep(this.stepCount);
      return true;
    }

    return false;
  }

  private readonly handleMotion = (ev: DeviceMotionEvent): void => {
    if (!this.enabled) return;
    const now = performance.now();

    const lin = ev.acceleration;
    const hasLinear =
      lin !== null &&
      lin !== undefined &&
      lin.x !== null &&
      lin.y !== null &&
      lin.z !== null &&
      (lin.x !== 0 || lin.y !== 0 || lin.z !== 0);

    if (hasLinear && lin && lin.x !== null && lin.y !== null && lin.z !== null) {
      if (!this.receivedEvent) {
        this.receivedEvent = true;
        this.onSensorActive?.();
      }
      this.processLinearAcceleration(lin.x, lin.y, lin.z, now);
      return;
    }

    const acc = ev.accelerationIncludingGravity;
    if (!acc || acc.x === null || acc.y === null || acc.z === null) return;

    if (!this.receivedEvent) {
      this.receivedEvent = true;
      this.onSensorActive?.();
    }
    this.processAcceleration(acc.x, acc.y, acc.z, now);
  };
}
