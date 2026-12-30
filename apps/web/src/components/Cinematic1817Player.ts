import type { CinematicScene } from '@visor/shared';
import { AmbientSoundEngine } from '../core/AmbientSoundEngine.js';
import type { GuideLanguage } from './BottomDrawer.js';

export interface CinematicPlayerCallbacks {
  onComplete: () => void;
  onSkipTo360: () => void;
  getLanguage: () => GuideLanguage;
  onToggleLanguage: () => void;
}

/**
 * Cinematic1817Player — Prólogo Cinematográfico «Tiempos del Moto Méndez (1817–1820)».
 *
 * Incluye:
 * - Reloj temporal animado `2026 ➔ 1817` al abrir.
 * - 4 escenas fotorrealistas 16:9 WebP con movimiento Ken Burns GPU-composited.
 * - Paisaje sonoro ambiental Web Audio API (0 KB) + voz natural bilingüe ES/EN.
 * - Etiqueta transparente `RECREACIÓN HISTÓRICA` y salto instantáneo al 360° real.
 */
export class Cinematic1817Player {
  private readonly root: HTMLElement;
  private readonly stageEl: HTMLElement;
  private readonly imageEl: HTMLImageElement;
  private readonly timeGateEl: HTMLElement;
  private readonly timeYearEl: HTMLElement;
  private readonly barsEl: HTMLElement;
  private readonly disclaimerEl: HTMLElement;
  private readonly yearBadgeEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly subEl: HTMLElement;
  private readonly captionEl: HTMLElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly soundBtn: HTMLButtonElement;

  private readonly scenes: readonly CinematicScene[];
  private readonly callbacks: CinematicPlayerCallbacks;
  private readonly ambient = new AmbientSoundEngine();

  private active = false;
  private paused = false;
  private muted = false;
  private sceneIndex = 0;
  private runToken = 0;
  private sceneTimer: ReturnType<typeof setTimeout> | null = null;
  private timeGateRaf: number | null = null;
  private onFinishRun: (() => void) | null = null;

  constructor(
    host: HTMLElement,
    scenes: readonly CinematicScene[],
    callbacks: CinematicPlayerCallbacks
  ) {
    this.scenes = scenes;
    this.callbacks = callbacks;

    this.root = document.createElement('section');
    this.root.className = 'cinema-overlay';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Cinemática Histórica Tiempos del Moto Méndez 1817');

    this.root.innerHTML = `
      <div class="cinema-stage" data-stage>
        <img class="cinema-img" data-img alt="" />
        <div class="cinema-vignette" aria-hidden="true"></div>
        <div class="cinema-embers" aria-hidden="true"></div>
      </div>

      <!-- Prólogo Reloj Temporal 2026 -> 1817 -->
      <div class="cinema-timegate" data-timegate hidden>
        <p class="cinema-timegate__kicker">VIAJE TEMPORAL · SAN LORENZO, TARIJA</p>
        <div class="cinema-timegate__year" data-timeyear>2026</div>
        <p class="cinema-timegate__sub">Tiempos de Eustaquio «Moto» Méndez</p>
      </div>

      <!-- Barras de progreso de capítulos + barra superior -->
      <div class="cinema-top">
        <div class="cinema-bars" data-bars></div>
        <div class="cinema-top-row">
          <span class="cinema-disclaimer glass-panel" data-disclaimer>RECREACIÓN HISTÓRICA · c. 1817</span>
          <div class="cinema-top-actions">
            <button type="button" class="mini-pill-btn" data-lang>ES</button>
            <button type="button" class="mini-pill-btn is-on" data-sound>🔊</button>
            <button type="button" class="cinema-skip-btn glass-panel" data-skip>
              Explorar en 360° →
            </button>
          </div>
        </div>
      </div>

      <!-- Subtítulos cinematográficos + controles de reproducción -->
      <div class="cinema-bottom">
        <div class="cinema-titles">
          <span class="cinema-year-badge" data-year-badge></span>
          <h2 class="cinema-title" data-title></h2>
          <p class="cinema-sub" data-sub></p>
        </div>

        <p class="cinema-caption glass-panel" data-caption aria-live="polite"></p>

        <div class="cinema-controls glass-panel">
          <button type="button" class="pres-ctrl-btn" data-prev title="Escena anterior">⏮</button>
          <button type="button" class="pres-ctrl-btn pres-ctrl-btn--primary" data-pause>❚❚ Pausar</button>
          <button type="button" class="pres-ctrl-btn" data-next title="Siguiente escena">⏭</button>
        </div>
      </div>
    `;

    host.appendChild(this.root);

    this.stageEl = this.require('[data-stage]');
    this.imageEl = this.require<HTMLImageElement>('[data-img]');
    this.timeGateEl = this.require('[data-timegate]');
    this.timeYearEl = this.require('[data-timeyear]');
    this.barsEl = this.require('[data-bars]');
    this.disclaimerEl = this.require('[data-disclaimer]');
    this.yearBadgeEl = this.require('[data-year-badge]');
    this.titleEl = this.require('[data-title]');
    this.subEl = this.require('[data-sub]');
    this.captionEl = this.require('[data-caption]');
    this.pauseBtn = this.require<HTMLButtonElement>('[data-pause]');
    this.langBtn = this.require<HTMLButtonElement>('[data-lang]');
    this.soundBtn = this.require<HTMLButtonElement>('[data-sound]');

    this.buildProgressBars();
    this.bindEvents();
  }

  public isActive(): boolean {
    return this.active;
  }

  public play(onFinish?: () => void): void {
    this.stopInternal();
    this.onFinishRun = onFinish ?? null;
    this.active = true;
    this.paused = false;
    this.sceneIndex = 0;
    this.pauseBtn.textContent = '❚❚ Pausar';
    this.langBtn.textContent = this.callbacks.getLanguage().toUpperCase();
    this.root.hidden = false;
    this.root.classList.remove('is-exiting');

    // Precarga silenciosa de las 4 escenas WebP para cortes sin parpadeo
    for (const s of this.scenes) {
      const preload = new Image();
      preload.src = s.imageUrl;
    }

    const token = ++this.runToken;
    this.ambient.setMuted(this.muted);
    this.ambient.start('wind');

    this.runTimeGateCountdown(token, () => {
      if (token === this.runToken && this.active) {
        this.playScene(0, token);
      }
    });
  }

  public close(invokeSkipCallback = false): void {
    if (!this.active) return;
    const skip = invokeSkipCallback;
    this.stopInternal();
    this.root.classList.add('is-exiting');
    setTimeout(() => {
      this.root.hidden = true;
      this.root.classList.remove('is-exiting');
      if (skip) {
        this.callbacks.onSkipTo360();
      }
    }, 280);
  }

  public dispose(): void {
    this.stopInternal();
    this.root.remove();
  }

  private runTimeGateCountdown(token: number, onDone: () => void): void {
    this.timeGateEl.hidden = false;
    const startYear = 2026;
    const targetYear = 1817;
    const durationMs = 1550;
    const t0 = performance.now();

    const step = (now: number): void => {
      if (token !== this.runToken || !this.active) return;
      const raw = Math.min(1, (now - t0) / durationMs);
      // Desaceleración suave llegando exactamente a 1817
      const eased = 1 - Math.pow(1 - raw, 3);
      const currentYear = Math.round(startYear - (startYear - targetYear) * eased);
      this.timeYearEl.textContent = String(currentYear);

      if (raw < 1) {
        this.timeGateRaf = requestAnimationFrame(step);
      } else {
        this.timeGateRaf = null;
        this.sceneTimer = setTimeout(() => {
          if (token !== this.runToken || !this.active) return;
          this.timeGateEl.hidden = true;
          onDone();
        }, 550);
      }
    };

    this.timeGateRaf = requestAnimationFrame(step);
  }

  private playScene(index: number, token: number): void {
    if (token !== this.runToken || !this.active) return;
    this.clearTimers();
    this.cancelSpeech();

    const scene = this.scenes[index];
    if (!scene) {
      this.completeCinematic();
      return;
    }

    this.sceneIndex = index;
    this.paused = false;
    this.pauseBtn.textContent = '❚❚ Pausar';
    this.updateBars(index, scene.durationSec);

    const lang = this.callbacks.getLanguage();
    this.langBtn.textContent = lang.toUpperCase();
    const narration = lang === 'en' ? scene.narrationEn : scene.narrationEs;

    this.disclaimerEl.textContent = scene.disclaimer;
    this.yearBadgeEl.textContent = scene.yearLabel;
    this.titleEl.textContent = scene.title;
    this.subEl.textContent = scene.subtitle;
    this.captionEl.textContent = `«${narration}»`;

    this.ambient.setMode(scene.ambientType);

    // Reinicia Ken Burns GPU-composited en la imagen de la escena
    this.imageEl.classList.remove('is-animating');
    this.imageEl.src = scene.imageUrl;
    this.imageEl.alt = `${scene.title} — ${scene.yearLabel}`;
    this.imageEl.style.setProperty('--kb-from-scale', String(scene.kenBurns.fromScale));
    this.imageEl.style.setProperty('--kb-to-scale', String(scene.kenBurns.toScale));
    this.imageEl.style.setProperty('--kb-from-x', `${scene.kenBurns.fromX}%`);
    this.imageEl.style.setProperty('--kb-to-x', `${scene.kenBurns.toX}%`);
    this.imageEl.style.setProperty('--kb-dur', `${scene.durationSec}s`);
    void this.imageEl.offsetWidth;
    this.imageEl.classList.add('is-animating');
    this.stageEl.classList.remove('is-paused');

    let moved = false;
    const goNext = (): void => {
      if (moved || token !== this.runToken || !this.active || this.paused) return;
      moved = true;
      this.clearTimers();
      this.playScene(index + 1, token);
    };

    if (!this.muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.speakScene(narration, lang, () => {
        if (token === this.runToken && this.active && !this.paused) {
          this.sceneTimer = setTimeout(goNext, 900);
        }
      });
      // Tope máximo por escena
      this.sceneTimer = setTimeout(goNext, (scene.durationSec + 4) * 1000);
    } else {
      this.sceneTimer = setTimeout(goNext, scene.durationSec * 1000);
    }
  }

  private completeCinematic(): void {
    const finishCb = this.onFinishRun;
    this.stopInternal();
    this.root.classList.add('is-exiting');
    setTimeout(() => {
      this.root.hidden = true;
      this.root.classList.remove('is-exiting');
      finishCb?.();
      this.callbacks.onComplete();
    }, 340);
  }

  private speakScene(text: string, lang: GuideLanguage, onEnd: () => void): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd();
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'en' ? 'en-US' : 'es-BO';
    u.rate = 0.94;
    u.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const prefs = lang === 'en' ? ['en-US', 'en-GB', 'en'] : ['es-BO', 'es-AR', 'es-MX', 'es-ES', 'es'];
    for (const p of prefs) {
      const match = voices.find((v) => v.lang.toLowerCase().startsWith(p.toLowerCase()));
      if (match) {
        u.voice = match;
        break;
      }
    }

    u.onend = onEnd;
    u.onerror = onEnd;
    window.speechSynthesis.speak(u);
  }

  private togglePause(): void {
    if (!this.active) return;
    if (this.paused) {
      this.paused = false;
      this.pauseBtn.textContent = '❚❚ Pausar';
      this.stageEl.classList.remove('is-paused');
      const token = ++this.runToken;
      this.playScene(this.sceneIndex, token);
    } else {
      this.paused = true;
      this.runToken += 1;
      this.clearTimers();
      this.cancelSpeech();
      this.pauseBtn.textContent = '▶ Reanudar';
      this.stageEl.classList.add('is-paused');
    }
  }

  private buildProgressBars(): void {
    this.barsEl.innerHTML = this.scenes
      .map(
        (_, i) => `
          <div class="cinema-bar" data-bar-idx="${i}">
            <div class="cinema-bar__fill"></div>
          </div>
        `
      )
      .join('');
  }

  private updateBars(activeIdx: number, durationSec: number): void {
    const bars = this.barsEl.querySelectorAll<HTMLElement>('[data-bar-idx]');
    bars.forEach((bar, i) => {
      const fill = bar.querySelector<HTMLElement>('.cinema-bar__fill');
      if (!fill) return;
      fill.style.transition = 'none';
      if (i < activeIdx) {
        fill.style.width = '100%';
      } else if (i > activeIdx) {
        fill.style.width = '0%';
      } else {
        fill.style.width = '0%';
        void fill.offsetWidth;
        fill.style.transition = `width ${durationSec}s linear`;
        fill.style.width = '100%';
      }
    });
  }

  private bindEvents(): void {
    this.require('[data-skip]').addEventListener('click', () => this.close(true));
    this.pauseBtn.addEventListener('click', () => this.togglePause());
    this.require('[data-prev]').addEventListener('click', () => {
      const token = ++this.runToken;
      this.timeGateEl.hidden = true;
      this.playScene(Math.max(0, this.sceneIndex - 1), token);
    });
    this.require('[data-next]').addEventListener('click', () => {
      const token = ++this.runToken;
      this.timeGateEl.hidden = true;
      this.playScene(this.sceneIndex + 1, token);
    });
    this.langBtn.addEventListener('click', () => {
      this.callbacks.onToggleLanguage();
      const token = ++this.runToken;
      if (this.timeGateEl.hidden) {
        this.playScene(this.sceneIndex, token);
      }
    });
    this.soundBtn.addEventListener('click', () => {
      this.muted = !this.muted;
      this.soundBtn.textContent = this.muted ? '🔇' : '🔊';
      this.soundBtn.classList.toggle('is-on', !this.muted);
      this.ambient.setMuted(this.muted);
      if (this.muted) this.cancelSpeech();
    });

    window.addEventListener('keydown', (ev) => {
      if (!this.active) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        this.close(true);
      } else if (ev.key === ' ') {
        ev.preventDefault();
        this.togglePause();
      } else if (ev.key === 'ArrowRight' || ev.key === 'PageDown') {
        ev.preventDefault();
        const token = ++this.runToken;
        this.timeGateEl.hidden = true;
        this.playScene(this.sceneIndex + 1, token);
      } else if (ev.key === 'ArrowLeft' || ev.key === 'PageUp') {
        ev.preventDefault();
        const token = ++this.runToken;
        this.timeGateEl.hidden = true;
        this.playScene(Math.max(0, this.sceneIndex - 1), token);
      }
    });
  }

  private stopInternal(): void {
    this.active = false;
    this.paused = false;
    this.runToken += 1;
    this.clearTimers();
    this.cancelSpeech();
    this.ambient.stop();
    this.timeGateEl.hidden = true;
  }

  private cancelSpeech(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  private clearTimers(): void {
    if (this.sceneTimer !== null) {
      clearTimeout(this.sceneTimer);
      this.sceneTimer = null;
    }
    if (this.timeGateRaf !== null) {
      cancelAnimationFrame(this.timeGateRaf);
      this.timeGateRaf = null;
    }
  }

  private require<T extends HTMLElement = HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) throw new Error(`Elemento faltante en Cinematic1817Player: ${selector}`);
    return el;
  }
}
