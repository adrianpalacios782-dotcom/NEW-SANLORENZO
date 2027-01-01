import type * as THREE from 'three';

export type DirtyReason =
  | 'init'
  | 'pointer'
  | 'inertia'
  | 'glsl-transition'
  | 'gaze-focus'
  | 'resize'
  | 'texture-ready'
  | 'visibility'
  | 'living'
  | 'xr';

export interface RenderTelemetry {
  fps: number;
  isIdle: boolean;
  isLiving: boolean;
  totalFrames: number;
  lastReason: DirtyReason;
}

interface ActiveTransition {
  id: string;
  startTime: number;
  durationMs: number;
  onTick: (progress: number, elapsedSec: number) => void;
  onComplete?: () => void;
}

export interface RenderLoopOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Callback ejecutado justo antes de cada frame (ej. proyectar HotspotLayer) */
  onBeforeRender?: (timestampMs: number) => void;
  /** Telemetría opcional para mostrar estado 0 FPS / Activo */
  onTelemetry?: (telemetry: RenderTelemetry) => void;
}

/**
 * RenderLoop — Orquestador 100% On-Demand (Patrón Dirty-Flag / 0% GPU en Reposo).
 *
 * A diferencia de un bucle tradicional que llama `requestAnimationFrame` a 60 fps
 * de forma indefinida (calentando móviles y drenando batería):
 * - En reposo NO existe ningún RAF agendado (`fps === 0`, 0 draw calls).
 * - Solo renderiza cuando recibe `markDirty(reason)` por:
 *   a) Interacción táctil/puntero o inercia decreciente.
 *   b) Transición GLSL acotada (<300 ms) entre salas o Hoy ↔ 1820.
 *   c) Cambio de foco de mirada central sobre un hotspot.
 * - Al ocultarse la pestaña (`document.hidden`), cancela cualquier frame pendiente.
 */
export class RenderLoop {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly onBeforeRender?: (timestampMs: number) => void;
  private readonly onTelemetry?: (telemetry: RenderTelemetry) => void;

  private rafId: number | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private livingTimer: ReturnType<typeof setTimeout> | null = null;
  private livingEnabled = false;
  private livingIntervalMs = 42; // ~24 FPS cinematográfico (eco-batería móvil)
  private livingAutoSleepMs = 14000;
  private lastActivityMs = 0;
  private dirty = false;
  private lastReason: DirtyReason = 'init';
  private totalFrames = 0;
  private lastFrameMs = 0;
  private currentFps = 0;
  private disposed = false;

  private readonly transitions = new Map<string, ActiveTransition>();
  private inertiaStep: ((dtSec: number) => boolean) | null = null;

  constructor(options: RenderLoopOptions) {
    this.renderer = options.renderer;
    this.scene = options.scene;
    this.camera = options.camera;
    this.onBeforeRender = options.onBeforeRender;
    this.onTelemetry = options.onTelemetry;

    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  /**
   * Solicita exactamente UN frame de renderizado. Si ya existe uno en cola,
   * coalesce múltiples eventos del mismo tick en un solo draw call.
   */
  public markDirty(reason: DirtyReason): void {
    if (this.disposed || document.hidden) return;
    if (reason !== 'living') {
      this.lastActivityMs = performance.now();
    }
    this.dirty = true;
    this.lastReason = reason;

    if (this.renderer.xr.isPresenting) return;
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  /**
   * Activa el modo «Escena Viva» acotado (~24 fps eco-batería) con auto-reposo
   * garantizado a 0 FPS tras `autoSleepMs` sin interacción del visitante.
   */
  public setLivingMode(
    enabled: boolean,
    options: { targetFps?: number; autoSleepMs?: number } = {}
  ): void {
    this.livingEnabled = enabled;
    if (options.targetFps !== undefined) {
      this.livingIntervalMs = Math.max(20, Math.round(1000 / Math.max(1, options.targetFps)));
    }
    if (options.autoSleepMs !== undefined) {
      this.livingAutoSleepMs = Math.max(500, options.autoSleepMs);
    }

    this.clearLivingTimer();
    if (enabled && !this.disposed && !document.hidden) {
      this.lastActivityMs = performance.now();
      this.markDirty('living');
    } else if (!enabled && this.rafId === null && !this.disposed) {
      this.currentFps = 0;
      this.emitTelemetry(true, false);
    }
  }

  public isLivingModeEnabled(): boolean {
    return this.livingEnabled;
  }

  /**
   * Ejecuta una animación temporal estrictamente acotada (ej. transición GLSL <300ms).
   * Al terminar, el motor vuelve automáticamente a 0 FPS.
   */
  public startTransition(
    id: string,
    durationMs: number,
    onTick: (progress: number, elapsedSec: number) => void,
    onComplete?: () => void
  ): void {
    if (this.disposed) return;
    this.transitions.set(id, {
      id,
      startTime: performance.now(),
      durationMs: Math.max(16, durationMs),
      onTick,
      onComplete,
    });
    this.markDirty('glsl-transition');
  }

  public cancelTransition(id: string): void {
    this.transitions.delete(id);
  }

  /**
   * Registra un paso de inercia tras soltar el arrastre táctil.
   * `stepFn(dtSec)` devuelve `true` mientras haya velocidad perceptible y `false`
   * en cuanto cae bajo el umbral -> detiene inmediatamente el RAF (0 FPS).
   */
  public startInertia(stepFn: (dtSec: number) => boolean): void {
    if (this.disposed) return;
    this.inertiaStep = stepFn;
    this.markDirty('inertia');
  }

  public stopInertia(): void {
    this.inertiaStep = null;
  }

  /**
   * Activa/desactiva el bucle nativo de WebXR únicamente durante sesiones inmersivas.
   */
  public setXRPresenting(presenting: boolean): void {
    if (presenting) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.renderer.setAnimationLoop((time: number) => {
        this.onBeforeRender?.(time);
        this.renderer.render(this.scene, this.camera);
        this.totalFrames += 1;
      });
    } else {
      this.renderer.setAnimationLoop(null);
      this.markDirty('xr');
    }
  }

  public dispose(): void {
    this.disposed = true;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.clearLivingTimer();
    this.transitions.clear();
    this.inertiaStep = null;
    this.renderer.setAnimationLoop(null);
  }

  private clearLivingTimer(): void {
    if (this.livingTimer !== null) {
      clearTimeout(this.livingTimer);
      this.livingTimer = null;
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.clearLivingTimer();
      this.emitTelemetry(true, false);
    } else {
      this.markDirty('visibility');
    }
  };

  private readonly tick = (nowMs: number): void => {
    this.rafId = null;
    if (this.disposed || document.hidden) return;

    const dtMs = this.lastFrameMs > 0 ? Math.min(50, nowMs - this.lastFrameMs) : 16.67;
    const dtSec = dtMs / 1000;
    this.currentFps = dtMs > 0 ? Math.min(120, Math.round(1000 / dtMs)) : 60;
    this.lastFrameMs = nowMs;

    let needsAnotherFrame = false;

    // 1. Evaluar transiciones GLSL acotadas (<300 ms)
    if (this.transitions.size > 0) {
      const completed: ActiveTransition[] = [];
      for (const tr of this.transitions.values()) {
        const rawProgress = (nowMs - tr.startTime) / tr.durationMs;
        const clamped = Math.min(1, Math.max(0, rawProgress));
        tr.onTick(clamped, nowMs * 0.001);
        this.dirty = true;
        this.lastReason = 'glsl-transition';

        if (clamped >= 1) {
          completed.push(tr);
        } else {
          needsAnotherFrame = true;
        }
      }
      for (const tr of completed) {
        this.transitions.delete(tr.id);
        tr.onComplete?.();
      }
    }

    // 2. Evaluar inercia táctil hasta umbral de reposo
    if (this.inertiaStep) {
      const stillMoving = this.inertiaStep(dtSec);
      this.dirty = true;
      this.lastReason = 'inertia';
      if (stillMoving) {
        needsAnotherFrame = true;
      } else {
        this.inertiaStep = null;
      }
    }

    // 3. Renderizar SOLO si hay estado sucio
    const isLivingTick = this.lastReason === 'living' && !needsAnotherFrame;
    if (this.dirty) {
      this.dirty = false;
      this.onBeforeRender?.(nowMs);
      this.renderer.render(this.scene, this.camera);
      this.totalFrames += 1;
      this.emitTelemetry(false, isLivingTick);
    }

    if (needsAnotherFrame) {
      this.clearLivingTimer();
      this.rafId = requestAnimationFrame(this.tick);
    } else if (
      this.livingEnabled &&
      !this.renderer.xr.isPresenting &&
      nowMs - this.lastActivityMs < this.livingAutoSleepMs
    ) {
      // Cadencia eco-batería (~24 fps) mediante temporizador discreto sin girar RAF a 60–120 Hz
      if (this.idleTimer !== null) {
        clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }
      this.clearLivingTimer();
      this.livingTimer = setTimeout(() => {
        this.livingTimer = null;
        if (!this.disposed && !document.hidden && this.livingEnabled) {
          this.markDirty('living');
        }
      }, this.livingIntervalMs);
    } else {
      this.clearLivingTimer();
      // Agenda marca de telemetría "0 FPS · Reposo" si no llegan nuevos eventos en 180 ms
      if (this.idleTimer !== null) clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => {
        if (this.rafId === null && this.livingTimer === null && !this.disposed) {
          this.currentFps = 0;
          this.lastFrameMs = 0;
          this.emitTelemetry(true, false);
        }
      }, 180);
    }
  };

  private emitTelemetry(isIdle: boolean, isLiving = false): void {
    this.onTelemetry?.({
      fps: isIdle ? 0 : isLiving ? Math.round(1000 / this.livingIntervalMs) : this.currentFps,
      isIdle,
      isLiving: !isIdle && isLiving,
      totalFrames: this.totalFrames,
      lastReason: this.lastReason,
    });
  }
}
