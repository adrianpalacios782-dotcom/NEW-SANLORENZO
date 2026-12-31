import { Euler, MathUtils, Quaternion, Vector3 } from 'three';

export interface GyroDelta {
  deltaYawRad: number;
  deltaPitchRad: number;
}

export interface GyroControllerOptions {
  onDelta: (delta: GyroDelta) => void;
  onSensorActive?: () => void;
}

interface DeviceOrientationEventWithPermission extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const Q_SCREEN_UPRIGHT = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2); // -90° en X (cámara trasera mirando al frente)
const AXIS_Z = new Vector3(0, 0, 1);

/**
 * GyroController — Control de cámara por giroscopio 3D basado en cuaterniones.
 *
 * - Usa matemática 3D libre de gimbal-lock para funcionar con el celular en vertical
 *   (mirando a través de la cámara trasera) o en horizontal sin saltos bruscos.
 * - Respeta 0% GPU en reposo: aplica una banda muerta angular (~0.11°) para que,
 *   al sostener el celular quieto, no dispare renders innecesarios.
 */
export class GyroController {
  private readonly onDelta: (delta: GyroDelta) => void;
  private readonly onSensorActive?: () => void;
  private enabled = false;
  private receivedData = false;
  private lastYawRad: number | null = null;
  private lastPitchRad: number | null = null;
  private readonly deadzoneRad = 0.002;

  private readonly tmpEuler = new Euler();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpScreenQuat = new Quaternion();
  private readonly tmpForward = new Vector3();

  constructor(options: ((delta: GyroDelta) => void) | GyroControllerOptions) {
    if (typeof options === 'function') {
      this.onDelta = options;
    } else {
      this.onDelta = options.onDelta;
      this.onSensorActive = options.onSensorActive;
    }
  }

  public static isSupported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public hasReceivedData(): boolean {
    return this.receivedData;
  }

  public async toggle(): Promise<boolean> {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  public async enable(): Promise<boolean> {
    if (this.enabled) return true;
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

    this.lastYawRad = null;
    this.lastPitchRad = null;
    this.receivedData = false;
    this.enabled = true;
    window.addEventListener('deviceorientation', this.handleOrientation, true);
    return true;
  }

  public disable(): void {
    if (!this.enabled) return;
    this.enabled = false;
    this.receivedData = false;
    this.lastYawRad = null;
    this.lastPitchRad = null;
    window.removeEventListener('deviceorientation', this.handleOrientation, true);
  }

  public dispose(): void {
    this.disable();
  }

  private resolveScreenAngleRad(): number {
    if (typeof window === 'undefined') return 0;
    const angle =
      window.screen?.orientation?.angle ??
      (typeof (window as unknown as { orientation?: number }).orientation === 'number'
        ? (window as unknown as { orientation: number }).orientation
        : 0);
    return MathUtils.degToRad(angle || 0);
  }

  private readonly handleOrientation = (ev: DeviceOrientationEvent): void => {
    if (!this.enabled || ev.alpha === null || ev.beta === null || ev.gamma === null) return;

    const alpha = MathUtils.degToRad(ev.alpha);
    const beta = MathUtils.degToRad(ev.beta);
    const gamma = MathUtils.degToRad(ev.gamma);
    const screenAngle = this.resolveScreenAngleRad();

    // Convierte ángulos W3C (Z-X'-Y'') a orientación de cámara mirando hacia afuera del teléfono
    this.tmpEuler.set(beta, alpha, -gamma, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpQuat.multiply(Q_SCREEN_UPRIGHT);
    this.tmpScreenQuat.setFromAxisAngle(AXIS_Z, -screenAngle);
    this.tmpQuat.multiply(this.tmpScreenQuat);

    this.tmpForward.set(0, 0, -1).applyQuaternion(this.tmpQuat);
    const yawRad = Math.atan2(-this.tmpForward.x, -this.tmpForward.z);
    const pitchRad = Math.asin(MathUtils.clamp(this.tmpForward.y, -0.98, 0.98));

    if (!this.receivedData) {
      this.receivedData = true;
      this.onSensorActive?.();
    }

    if (this.lastYawRad === null || this.lastPitchRad === null) {
      this.lastYawRad = yawRad;
      this.lastPitchRad = pitchRad;
      return;
    }

    const deltaYawRad = Math.atan2(
      Math.sin(yawRad - this.lastYawRad),
      Math.cos(yawRad - this.lastYawRad)
    );
    const deltaPitchRad = pitchRad - this.lastPitchRad;

    // Banda muerta: ignora micro-vibraciones y conserva 0 FPS en reposo
    if (Math.abs(deltaYawRad) < this.deadzoneRad && Math.abs(deltaPitchRad) < this.deadzoneRad) {
      return;
    }

    this.lastYawRad = yawRad;
    this.lastPitchRad = pitchRad;

    this.onDelta({
      deltaYawRad,
      deltaPitchRad: deltaPitchRad * 0.85,
    });
  };
}
