export interface CameraArResult {
  ok: boolean;
  reason?: 'INSECURE_CONTEXT' | 'UNSUPPORTED' | 'DENIED';
  message?: string;
}

/**
 * CameraArController — Gestor de cámara trasera en vivo para Modo Portal AR.
 *
 * Monta un `<video playsinline muted>` detrás del canvas WebGL transparente y
 * apaga todos los tracks (`track.stop()`) al instante al salir de AR para
 * garantizar 0% consumo de cámara/batería en reposo.
 */
export class CameraArController {
  private readonly videoEl: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private active = false;

  constructor(videoEl: HTMLVideoElement) {
    this.videoEl = videoEl;
  }

  public isActive(): boolean {
    return this.active;
  }

  public async start(): Promise<CameraArResult> {
    if (this.active) return { ok: true };

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return {
        ok: false,
        reason: 'INSECURE_CONTEXT',
        message:
          'Los celulares exigen HTTPS para abrir la cámara. Puedes probar igual el Portal con «👣 Dar paso» o abrir el sitio vía HTTPS.',
      };
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return {
        ok: false,
        reason: 'UNSUPPORTED',
        message: 'Este navegador no expone acceso a la cámara (getUserMedia).',
      };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      this.stream = stream;
      this.videoEl.srcObject = stream;
      this.videoEl.hidden = false;
      await this.videoEl.play();
      this.active = true;
      return { ok: true };
    } catch {
      this.stop();
      return {
        ok: false,
        reason: 'DENIED',
        message: 'Permiso de cámara denegado o cámara ocupada por otra app.',
      };
    }
  }

  public stop(): void {
    this.active = false;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.videoEl.pause();
    this.videoEl.srcObject = null;
    this.videoEl.hidden = true;
  }

  public dispose(): void {
    this.stop();
  }
}
