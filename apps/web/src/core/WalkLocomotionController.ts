export interface WalkFrameState {
  /** Distancia física avanzada dentro de la sala actual (0 .. maxDist) */
  forwardDist: number;
  /** Oscilación vertical orgánica de la cabeza al caminar (m) */
  bobY: number;
  /** Micro-inclinación lateral sutil sincronizada con la pisada (rad) */
  rollRad: number;
  /** Reducción progresiva de FOV al acercarse al frente de la sala (grados, <= 0) */
  fovDeltaDeg: number;
  /** Progreso normalizado (0 .. 1) hacia el umbral de la siguiente sala */
  progress01: number;
  /** true mientras haya movimiento o inercia activa; false -> motor vuelve a 0 FPS */
  isMoving: boolean;
}

export interface WalkLocomotionOptions {
  /** Distancia total dentro de una sala antes de cruzar al siguiente ambiente */
  maxDist?: number;
  /** Velocidad máxima sostenida al mantener pulsado caminar (u/s) */
  cruiseSpeed?: number;
  /** Impulso inyectado por cada paso físico o toque corto */
  stepImpulseSpeed?: number;
  /** Zoom máximo en grados FOV al llegar al umbral */
  maxFovZoomDeg?: number;
  onFootstepImpact?: () => void;
  onThresholdReached?: (direction: 'forward' | 'backward') => void;
}

/**
 * WalkLocomotionController — Motor de caminata continua con física orgánica de paso humano.
 *
 * Diseñado para ejecutarse únicamente dentro del ciclo de inercia de `RenderLoop`:
 * cuando el usuario deja de caminar o suelta el control táctil, la velocidad decae
 * exponencialmente hasta 0 y `isMoving` pasa a `false` -> 0% GPU en reposo.
 */
export class WalkLocomotionController {
  private readonly maxDist: number;
  private readonly cruiseSpeed: number;
  private readonly stepImpulseSpeed: number;
  private readonly maxFovZoomDeg: number;
  private readonly onFootstepImpact?: () => void;
  private readonly onThresholdReached?: (direction: 'forward' | 'backward') => void;

  private forwardDist = 0;
  private velocity = 0;
  private stridePhase = 0;
  private lastHalfCycle = 0;
  private holdDirection: -1 | 0 | 1 = 0;
  private backPressure = 0;
  private thresholdFired = false;

  constructor(options: WalkLocomotionOptions = {}) {
    this.maxDist = options.maxDist ?? 4.4;
    this.cruiseSpeed = options.cruiseSpeed ?? 2.15;
    this.stepImpulseSpeed = options.stepImpulseSpeed ?? 3.85;
    this.maxFovZoomDeg = options.maxFovZoomDeg ?? 11.5;
    this.onFootstepImpact = options.onFootstepImpact;
    this.onThresholdReached = options.onThresholdReached;
  }

  public setHoldDirection(dir: -1 | 0 | 1): void {
    this.holdDirection = dir;
    if (dir !== 0) {
      this.thresholdFired = false;
    }
  }

  /**
   * Inyecta una zancada física natural (acelerómetro o toque breve).
   * Con ~3 pasos continuos se recorre la sala completa y se cruza la puerta.
   */
  public addStepImpulse(direction: 1 | -1 = 1): void {
    this.thresholdFired = false;
    if (direction === 1) {
      this.velocity = Math.min(this.cruiseSpeed * 2.0, Math.max(0, this.velocity) + this.stepImpulseSpeed);
      this.backPressure = 0;
    } else {
      if (this.forwardDist <= 0.15) {
        this.thresholdFired = true;
        this.velocity = 0;
        this.onThresholdReached?.('backward');
        return;
      }
      this.velocity = Math.max(-this.cruiseSpeed * 1.9, Math.min(0, this.velocity) - this.stepImpulseSpeed);
    }
  }

  /**
   * Avanza la simulación física `dtSec` segundos y devuelve la pose de cámara resultante.
   */
  public step(dtSec: number): WalkFrameState {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    if (this.holdDirection !== 0) {
      const targetVel = this.holdDirection * this.cruiseSpeed;
      const accelBlend = 1 - Math.exp(-7.5 * dt);
      this.velocity += (targetVel - this.velocity) * accelBlend;
    } else {
      // Frenado natural con inercia (~0.75 s hasta reposo; ~1.48 u por zancada -> 3 pasos cruzan una sala)
      const damping = Math.exp(-2.6 * dt);
      this.velocity *= damping;
      if (Math.abs(this.velocity) < 0.03) {
        this.velocity = 0;
      }
    }

    const nextDist = this.forwardDist + this.velocity * dt;

    if (nextDist < 0) {
      this.forwardDist = 0;
      if (this.holdDirection === -1) {
        this.backPressure += dt;
        if (this.backPressure >= 0.45 && !this.thresholdFired) {
          this.thresholdFired = true;
          this.backPressure = 0;
          this.velocity = 0;
          this.onThresholdReached?.('backward');
        }
      } else {
        this.velocity = 0;
        this.backPressure = 0;
      }
    } else if (nextDist >= this.maxDist) {
      this.forwardDist = this.maxDist;
      this.backPressure = 0;
      if (!this.thresholdFired) {
        this.thresholdFired = true;
        this.velocity = 0;
        this.onThresholdReached?.('forward');
      }
    } else {
      this.forwardDist = nextDist;
      this.backPressure = 0;
    }

    // Cadencia de zancada humana (~2.1 pasos/s a velocidad de crucero)
    const speed = Math.abs(this.velocity);
    if (speed > 0.04) {
      this.stridePhase += speed * 3.15 * dt;
      const currentHalfCycle = Math.floor(this.stridePhase / Math.PI);
      if (currentHalfCycle > this.lastHalfCycle) {
        this.lastHalfCycle = currentHalfCycle;
        this.onFootstepImpact?.();
      }
    }

    return this.getSnapshot();
  }

  public getSnapshot(): WalkFrameState {
    const speed = Math.abs(this.velocity);
    const motionBlend = Math.min(1, speed / 1.35);
    const bobY = -Math.abs(Math.sin(this.stridePhase)) * 0.22 * motionBlend;
    const rollRad = Math.sin(this.stridePhase) * 0.0085 * motionBlend;
    const progress01 = Math.min(1, Math.max(0, this.forwardDist / this.maxDist));
    const fovDeltaDeg = -progress01 * this.maxFovZoomDeg;
    const isMoving = this.holdDirection !== 0 || speed > 0.03;

    return {
      forwardDist: this.forwardDist,
      bobY,
      rollRad,
      fovDeltaDeg,
      progress01,
      isMoving,
    };
  }

  public resetForNewSpace(): void {
    this.forwardDist = 0;
    this.velocity = 0;
    this.stridePhase = 0;
    this.lastHalfCycle = 0;
    this.backPressure = 0;
    this.thresholdFired = false;
  }

  public stop(): void {
    this.holdDirection = 0;
    this.resetForNewSpace();
  }
}
