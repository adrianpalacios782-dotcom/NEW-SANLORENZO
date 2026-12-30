import type { TimePeriod } from '@visor/shared';

export interface TimeSliderCallbacks {
  /** Valor continuo 0.0 (Hoy / Gravedad) -> 1.0 (Antigravedad 1820) para el shader GLSL */
  onMixChange: (mix: number) => void;
  /** Disparado cuando cruza la frontera temporal hacia Hoy o 1820 */
  onPeriodCommit: (period: TimePeriod, targetMix: number) => void;
}

/**
 * TimeSlider — Control táctil de gravedad temporal (Hoy ↔ Antigravedad 1820).
 *
 * Incluye:
 * - Captura táctil ergonómica sin conflictos con el arrastre 360° (`stopPropagation`).
 * - Feedback háptico sutil (`navigator.vibrate`) al cruzar el umbral 50% y al fijar época.
 * - Transición suave hacia el uniform GLSL `uEraMix`.
 */
export class TimeSlider {
  private readonly root: HTMLElement;
  private readonly trackEl: HTMLElement;
  private readonly fillEl: HTMLElement;
  private readonly thumbEl: HTMLElement;
  private readonly leftLabel: HTMLButtonElement;
  private readonly rightLabel: HTMLButtonElement;
  private readonly callbacks: TimeSliderCallbacks;

  private mix = 1.0; // Inicia en Modo Antigravedad 1820
  private dragging = false;
  private crossedHalf = true;

  constructor(host: HTMLElement, callbacks: TimeSliderCallbacks, initialPeriod: TimePeriod = '1820') {
    this.callbacks = callbacks;
    this.mix = initialPeriod === '1820' ? 1.0 : 0.0;
    this.crossedHalf = this.mix >= 0.5;

    this.root = document.createElement('section');
    this.root.className = 'time-slider glass-panel';
    this.root.setAttribute('aria-label', 'Control temporal Hoy y Antigravedad 1820');
    this.root.innerHTML = `
      <div class="time-slider__labels">
        <button type="button" class="time-slider__era" data-era="present">GRAVEDAD · HOY</button>
        <button type="button" class="time-slider__era" data-era="1820">ANTIGRAVEDAD (1820)</button>
      </div>
      <div
        class="time-slider__track"
        role="slider"
        tabindex="0"
        aria-label="Desliza para alterar la gravedad temporal"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow="${Math.round(this.mix * 100)}"
      >
        <div class="time-slider__fill"></div>
        <div class="time-slider__thumb"></div>
      </div>
      <p class="time-slider__hint">« Desliza para alterar la gravedad temporal »</p>
    `;

    host.appendChild(this.root);

    this.trackEl = this.requireEl('.time-slider__track');
    this.fillEl = this.requireEl('.time-slider__fill');
    this.thumbEl = this.requireEl('.time-slider__thumb');
    this.leftLabel = this.requireEl('[data-era="present"]') as HTMLButtonElement;
    this.rightLabel = this.requireEl('[data-era="1820"]') as HTMLButtonElement;

    this.bindEvents();
    this.renderVisual(this.mix);
  }

  public getPeriod(): TimePeriod {
    return this.mix >= 0.5 ? '1820' : 'present';
  }

  public setMixExternally(mix: number): void {
    this.mix = Math.min(1, Math.max(0, mix));
    this.crossedHalf = this.mix >= 0.5;
    this.renderVisual(this.mix);
  }

  public snapToPeriod(period: TimePeriod): void {
    const target = period === '1820' ? 1.0 : 0.0;
    this.mix = target;
    this.crossedHalf = period === '1820';
    this.renderVisual(target);
    this.triggerHaptic(14);
    this.callbacks.onPeriodCommit(period, target);
  }

  public dispose(): void {
    this.root.remove();
  }

  private bindEvents(): void {
    this.root.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    this.leftLabel.addEventListener('click', () => this.snapToPeriod('present'));
    this.rightLabel.addEventListener('click', () => this.snapToPeriod('1820'));

    this.trackEl.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      this.dragging = true;
      this.trackEl.setPointerCapture(ev.pointerId);
      this.updateFromClientX(ev.clientX);
    });

    this.trackEl.addEventListener('pointermove', (ev) => {
      if (!this.dragging) return;
      ev.stopPropagation();
      this.updateFromClientX(ev.clientX);
    });

    const finishDrag = (ev: PointerEvent): void => {
      if (!this.dragging) return;
      ev.stopPropagation();
      this.dragging = false;
      if (this.trackEl.hasPointerCapture(ev.pointerId)) {
        this.trackEl.releasePointerCapture(ev.pointerId);
      }
      const committedPeriod: TimePeriod = this.mix >= 0.5 ? '1820' : 'present';
      const targetMix = committedPeriod === '1820' ? 1.0 : 0.0;
      this.triggerHaptic(12);
      this.callbacks.onPeriodCommit(committedPeriod, targetMix);
    };

    this.trackEl.addEventListener('pointerup', finishDrag);
    this.trackEl.addEventListener('pointercancel', finishDrag);

    this.trackEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        this.snapToPeriod('present');
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        this.snapToPeriod('1820');
      }
    });
  }

  private updateFromClientX(clientX: number): void {
    const rect = this.trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    const raw = (clientX - rect.left) / rect.width;
    const clamped = Math.min(1, Math.max(0, raw));
    this.mix = clamped;

    const nowHalf = clamped >= 0.5;
    if (nowHalf !== this.crossedHalf) {
      this.crossedHalf = nowHalf;
      this.triggerHaptic(10);
    }

    this.renderVisual(clamped);
    this.callbacks.onMixChange(clamped);
  }

  private renderVisual(value: number): void {
    const pct = (value * 100).toFixed(2);
    this.fillEl.style.width = `${pct}%`;
    this.thumbEl.style.left = `${pct}%`;
    this.trackEl.setAttribute('aria-valuenow', String(Math.round(value * 100)));
    this.leftLabel.classList.toggle('is-active', value < 0.5);
    this.rightLabel.classList.toggle('is-active', value >= 0.5);
  }

  private triggerHaptic(durationMs: number): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(durationMs);
      } catch {
        // Algunos navegadores móviles bloquean vibración antes del primer gesto
      }
    }
  }

  private requireEl(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Elemento faltante en TimeSlider: ${selector}`);
    return el;
  }
}
