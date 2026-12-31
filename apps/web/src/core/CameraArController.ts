export type CameraFacingMode = 'environment' | 'user';

export interface CameraArResult {
  ok: boolean;
  facingMode?: CameraFacingMode;
  reason?: 'INSECURE_CONTEXT' | 'UNSUPPORTED' | 'DENIED' | 'NOT_FOUND' | 'BUSY';
  message?: string;
}

/**
 * CameraArController — Gestor de cámara en vivo (trasera/frontal) para Modo Portal AR.
 *
 * Monta un `<video playsinline muted>` detrás del canvas WebGL transparente con
 * cascada de constraints compatible con Android, iOS Safari y laptops, y apaga
 * todos los tracks (`track.stop()`) al salir para 0% consumo en reposo.
 */
export class CameraArController {
  private readonly videoEl: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private active = false;
  private facingMode: CameraFacingMode = 'environment';

  constructor(videoEl: HTMLVideoElement) {
    this.videoEl = videoEl;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getFacingMode(): CameraFacingMode {
    return this.facingMode;
  }

  public async start(preferredFacing: CameraFacingMode = this.facingMode): Promise<CameraArResult> {
    if (this.active && preferredFacing === this.facingMode) {
      return { ok: true, facingMode: this.facingMode };
    }

    this.stop();
    this.facingMode = preferredFacing;

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return {
        ok: false,
        reason: 'INSECURE_CONTEXT',
        message:
          'Los celulares exigen HTTPS para abrir la cámara. Abre el sitio por HTTPS o usa «👣 Avanzar» para probar el recorrido.',
      };
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return {
        ok: false,
        reason: 'UNSUPPORTED',
        message: 'Este navegador no expone acceso a la cámara (getUserMedia).',
      };
    }

    const attempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: preferredFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      },
      {
        video: { facingMode: preferredFacing },
        audio: false,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let lastError: unknown = null;
    for (const constraints of attempts) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        const videoTrack = stream.getVideoTracks()[0];
        const actualFacing = videoTrack?.getSettings().facingMode;
        if (actualFacing === 'user' || actualFacing === 'environment') {
          this.facingMode = actualFacing;
        }

        this.stream = stream;
        this.videoEl.setAttribute('playsinline', 'true');
        this.videoEl.setAttribute('webkit-playsinline', 'true');
        this.videoEl.muted = true;
        this.videoEl.autoplay = true;
        this.videoEl.srcObject = stream;
        this.videoEl.classList.toggle('is-front', this.facingMode === 'user');
        this.videoEl.hidden = false;

        await this.videoEl.play();
        this.active = true;
        return { ok: true, facingMode: this.facingMode };
      } catch (err) {
        lastError = err;
        const errName = err instanceof Error ? err.name : '';
        // Si el usuario denegó explícitamente el permiso, no insistimos con otros constraints
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          break;
        }
      }
    }

    this.stop();
    const errName = lastError instanceof Error ? lastError.name : '';
    if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
      return {
        ok: false,
        reason: 'NOT_FOUND',
        message: 'No se encontró ninguna cámara en este dispositivo. Igual puedes caminar con «👣 Avanzar».',
      };
    }
    if (errName === 'NotReadableError' || errName === 'TrackStartError') {
      return {
        ok: false,
        reason: 'BUSY',
        message: 'La cámara está siendo usada por otra aplicación. Ciérrala y toca «🔄 Cam».',
      };
    }
    return {
      ok: false,
      reason: 'DENIED',
      message:
        'Permiso de cámara denegado. Habilita la cámara en el candado del navegador y toca «🔄 Cam».',
    };
  }

  public async switchCamera(): Promise<CameraArResult> {
    const nextFacing: CameraFacingMode = this.facingMode === 'environment' ? 'user' : 'environment';
    return this.start(nextFacing);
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
    this.videoEl.classList.remove('is-front');
    this.videoEl.hidden = true;
  }

  public dispose(): void {
    this.stop();
  }
}
