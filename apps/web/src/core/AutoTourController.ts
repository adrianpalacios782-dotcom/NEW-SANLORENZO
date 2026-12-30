import type { Hotspot, Space, TimePeriod } from '@visor/shared';

export type AutoTourStatus =
  | 'inactive'
  | 'playing'
  | 'paused'
  | 'asking'
  | 'chapter-prompt'
  | 'completed';

export interface PresentationSnapshot {
  status: AutoTourStatus;
  spaceIndex: number;
  totalSpaces: number;
  currentSpace: Space;
  spotlightHotspot: Hotspot | null;
  statusText: string;
  countdownSec: number | null;
}

export interface AutoTourCallbacks {
  getSpaces: () => readonly Space[];
  getCurrentSpace: () => Space;
  focusHotspot: (hotspot: Hotspot, durationMs: number) => void;
  startSlowPan: (durationMs: number) => void;
  cancelCameraMotion: () => void;
  setEraPeriod: (period: TimePeriod) => void;
  startSpaceNarration: (onComplete: () => void) => void;
  stopNarration: () => void;
  navigateToSpace: (spaceId: string) => Promise<void>;
  onSnapshot: (snapshot: PresentationSnapshot) => void;
  onCompleteTour?: () => void;
}

/**
 * AutoTourController — Director de Escena Interactivo en 3 Actos.
 *
 * Coreografía por sala:
 * - Acto 1: Enfoque suave al hotspot estrella (con tarjeta PiP de foto real) + voz ES/EN.
 * - Acto 2: Pulso temporal automático Hoy -> 1820 (shader GLSL) + paneo cinematográfico.
 * - Acto 3: Pausa de decisión interactiva (3s) para preguntar, pausar o pasar al siguiente capítulo.
 *
 * Cualquier arrastre manual pausa sin destruir el tour (0 FPS en reposo al soltar)
 * permitiendo reanudar exactamente en el capítulo actual.
 */
export class AutoTourController {
  private readonly callbacks: AutoTourCallbacks;
  private status: AutoTourStatus = 'inactive';
  private spotlightHotspot: Hotspot | null = null;
  private statusText = '';
  private countdownSec: number | null = null;
  private runToken = 0;

  private eraTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private advanceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxWaitTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(callbacks: AutoTourCallbacks) {
    this.callbacks = callbacks;
  }

  public getStatus(): AutoTourStatus {
    return this.status;
  }

  public isActive(): boolean {
    return this.status !== 'inactive';
  }

  public start(): void {
    this.runToken += 1;
    this.status = 'playing';
    this.runChapter(this.runToken);
  }

  public pause(reason = 'En pausa · Exploración libre'): void {
    if (this.status === 'inactive') return;
    this.runToken += 1;
    this.clearTimers();
    this.callbacks.cancelCameraMotion();
    this.callbacks.stopNarration();
    this.status = 'paused';
    this.countdownSec = null;
    this.statusText = reason;
    this.emitSnapshot();
  }

  public enterAskMode(): void {
    if (this.status === 'inactive') return;
    this.runToken += 1;
    this.clearTimers();
    this.callbacks.cancelCameraMotion();
    this.callbacks.stopNarration();
    this.status = 'asking';
    this.countdownSec = null;
    this.statusText = 'Conversando con Mariana · Toca ▶ Reanudar al terminar';
    this.emitSnapshot();
  }

  public resume(): void {
    if (this.status === 'inactive') {
      this.start();
      return;
    }
    this.runToken += 1;
    this.status = 'playing';
    this.countdownSec = null;
    this.runChapter(this.runToken);
  }

  public togglePause(): void {
    if (this.status === 'playing' || this.status === 'chapter-prompt') {
      this.pause();
    } else if (this.status === 'paused' || this.status === 'asking') {
      this.resume();
    }
  }

  public async nextChapter(): Promise<void> {
    if (this.status === 'inactive') return;
    const spaces = this.callbacks.getSpaces();
    const idx = this.getCurrentIndex();
    const next = spaces[idx + 1];
    if (!next) {
      this.finishPresentation();
      return;
    }
    await this.jumpToSpace(next.id);
  }

  public async prevChapter(): Promise<void> {
    if (this.status === 'inactive') return;
    const spaces = this.callbacks.getSpaces();
    const idx = this.getCurrentIndex();
    const prev = spaces[Math.max(0, idx - 1)];
    if (!prev) return;
    await this.jumpToSpace(prev.id);
  }

  public async jumpToSpace(spaceId: string): Promise<void> {
    if (this.status === 'inactive') return;
    const token = ++this.runToken;
    this.clearTimers();
    this.callbacks.cancelCameraMotion();
    this.callbacks.stopNarration();
    this.countdownSec = null;

    if (this.callbacks.getCurrentSpace().id !== spaceId) {
      await this.callbacks.navigateToSpace(spaceId);
    }
    if (token !== this.runToken) return;

    this.status = 'playing';
    this.advanceTimer = setTimeout(() => {
      if (token === this.runToken && this.status === 'playing') {
        this.runChapter(token);
      }
    }, 340);
  }

  public stop(): void {
    if (this.status === 'inactive') return;
    this.runToken += 1;
    this.clearTimers();
    this.callbacks.cancelCameraMotion();
    this.callbacks.stopNarration();
    this.status = 'inactive';
    this.spotlightHotspot = null;
    this.countdownSec = null;
    this.statusText = '';
    this.emitSnapshot();
  }

  public dispose(): void {
    this.stop();
  }

  private runChapter(token: number): void {
    if (token !== this.runToken || this.status !== 'playing') return;
    this.clearTimers();

    const current = this.callbacks.getCurrentSpace();
    const spaces = this.callbacks.getSpaces();
    const idx = this.getCurrentIndex();
    const nextSpace = idx >= 0 && idx + 1 < spaces.length ? spaces[idx + 1] : null;

    // Selecciona el hotspot estrella (prioriza aquellos con fotografía real de detalle)
    this.spotlightHotspot =
      current.hotspots.find((h) => h.imageUrl) ?? current.hotspots[0] ?? null;
    this.countdownSec = null;
    this.statusText = `Capítulo ${String(current.order).padStart(2, '0')}/${spaces.length} · ${current.name}`;

    // Acto 1: Presente nítido + enfoque suave al hotspot destacado + voz ES/EN
    this.callbacks.setEraPeriod('present');
    if (this.spotlightHotspot) {
      this.callbacks.focusHotspot(this.spotlightHotspot, 1500);
    } else {
      this.callbacks.startSlowPan(8500);
    }
    this.emitSnapshot();

    // Acto 2: Pulso temporal automático Hoy -> 1820 + paneo panorámico lento
    this.eraTimer = setTimeout(() => {
      if (token !== this.runToken || this.status !== 'playing') return;
      this.callbacks.setEraPeriod('1820');
      this.statusText = `${current.name} · Viaje Temporal 1820`;
      this.emitSnapshot();
      this.callbacks.startSlowPan(7600);
    }, 3800);

    // Acto 3: Al concluir la narración -> pausa de decisión interactiva (3s)
    let enteredPrompt = false;
    const enterChapterPrompt = (): void => {
      if (enteredPrompt || token !== this.runToken || this.status !== 'playing') return;
      enteredPrompt = true;
      this.clearTimers();

      if (!nextSpace) {
        this.finishPresentation();
        return;
      }

      this.status = 'chapter-prompt';
      this.countdownSec = 3;
      this.statusText = `Siguiente: ${nextSpace.name} en 3s`;
      this.emitSnapshot();

      this.countdownTimer = setInterval(() => {
        if (token !== this.runToken || this.status !== 'chapter-prompt') {
          this.clearTimers();
          return;
        }
        const remaining = (this.countdownSec ?? 1) - 1;
        if (remaining <= 0) {
          this.clearTimers();
          void this.jumpToSpace(nextSpace.id);
        } else {
          this.countdownSec = remaining;
          this.statusText = `Siguiente: ${nextSpace.name} en ${remaining}s`;
          this.emitSnapshot();
        }
      }, 1000);
    };

    this.callbacks.startSpaceNarration(enterChapterPrompt);
    // Tope de seguridad si la síntesis de voz no emite onend en algún dispositivo
    this.maxWaitTimer = setTimeout(enterChapterPrompt, 15500);
  }

  private finishPresentation(): void {
    this.clearTimers();
    this.callbacks.cancelCameraMotion();
    this.status = 'completed';
    this.countdownSec = null;
    this.statusText = '★ Recorrido guiado completado · Abriendo Pasaporte Cultural';
    this.emitSnapshot();

    const token = this.runToken;
    this.advanceTimer = setTimeout(() => {
      if (token !== this.runToken) return;
      this.stop();
      this.callbacks.onCompleteTour?.();
    }, 1800);
  }

  private getCurrentIndex(): number {
    const spaces = this.callbacks.getSpaces();
    const currentId = this.callbacks.getCurrentSpace().id;
    return Math.max(
      0,
      spaces.findIndex((s) => s.id === currentId)
    );
  }

  private emitSnapshot(): void {
    const spaces = this.callbacks.getSpaces();
    this.callbacks.onSnapshot({
      status: this.status,
      spaceIndex: this.getCurrentIndex(),
      totalSpaces: spaces.length,
      currentSpace: this.callbacks.getCurrentSpace(),
      spotlightHotspot: this.spotlightHotspot,
      statusText: this.statusText,
      countdownSec: this.countdownSec,
    });
  }

  private clearTimers(): void {
    if (this.eraTimer !== null) {
      clearTimeout(this.eraTimer);
      this.eraTimer = null;
    }
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
    if (this.maxWaitTimer !== null) {
      clearTimeout(this.maxWaitTimer);
      this.maxWaitTimer = null;
    }
  }
}
