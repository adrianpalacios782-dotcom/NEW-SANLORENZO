import type { Hotspot, Space, TimePeriod } from '@visor/shared';
import type { PresentationSnapshot } from '../core/AutoTourController.js';
import type { GuideLanguage } from './BottomDrawer.js';

export interface PresentationHudCallbacks {
  onPrev: () => void;
  onTogglePause: () => void;
  onNext: () => void;
  onJumpToSpace: (spaceId: string) => void;
  onAskHere: () => void;
  onResumeFromAsk: () => void;
  onToggleEra: () => void;
  onOpenCinematic1817: () => void;
  onToggleLanguage: () => void;
  onToggleVoice: () => void;
  onToggleFullscreen: () => void;
  onOpenHotspotDetail: (hotspot: Hotspot) => void;
  onExit: () => void;
}

/**
 * PresentationHud — Interfaz Cinematográfica de Director para el Modo Presentación.
 *
 * Deja >90% de la escena 360° libre y combina:
 * 1. Tarjeta Spotlight PiP con la fotografía real de la pieza destacada.
 * 2. Subtítulos grandes tipo documental con retrato reactivo de Mariana y ES/EN.
 * 3. Barra de capítulos clicables (01..06) + controles táctiles y atajos de clicker.
 */
export class PresentationHud {
  private readonly root: HTMLElement;
  private readonly pipCard: HTMLElement;
  private readonly pipImg: HTMLImageElement;
  private readonly pipTitle: HTMLElement;
  private readonly pipSub: HTMLElement;
  private readonly subtitleBar: HTMLElement;
  private readonly avatarFrame: HTMLElement;
  private readonly subtitleText: HTMLElement;
  private readonly statusTextEl: HTMLElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly voiceBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly eraBtn: HTMLButtonElement;
  private readonly chaptersEl: HTMLElement;
  private readonly countdownFill: HTMLElement;
  private readonly resumePill: HTMLButtonElement;

  private readonly spaces: readonly Space[];
  private readonly callbacks: PresentationHudCallbacks;
  private currentHotspot: Hotspot | null = null;

  constructor(host: HTMLElement, spaces: readonly Space[], callbacks: PresentationHudCallbacks) {
    this.spaces = spaces;
    this.callbacks = callbacks;

    this.root = document.createElement('section');
    this.root.className = 'pres-hud';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', 'Controles del Modo Presentación Interactivo');

    this.root.innerHTML = `
      <!-- Tarjeta Spotlight PiP con foto real del hotspot destacado -->
      <article class="pres-pip glass-panel" data-pip hidden>
        <img class="pres-pip__img" data-pip-img alt="" loading="lazy" />
        <div class="pres-pip__body">
          <span class="pres-pip__kicker">✦ PIEZA DESTACADA</span>
          <strong class="pres-pip__title" data-pip-title></strong>
          <p class="pres-pip__sub" data-pip-sub></p>
          <button type="button" class="mini-pill-btn is-on" data-pip-detail>Ver ficha completa</button>
        </div>
      </article>

      <!-- Píldora flotante cuando el usuario pregunta a Mariana en medio del tour -->
      <button type="button" class="pres-resume-pill glass-panel" data-resume-pill hidden>
        ▶ Reanudar Presentación
      </button>

      <!-- Banda inferior cinematográfica: Subtítulos grandes + Barra de Director -->
      <div class="pres-bottom" data-pres-bottom>
        <div class="pres-subtitle-box glass-panel" data-subtitle-bar>
          <div class="pres-avatar" data-pres-avatar>
            <div class="avatar-frame__wave"></div>
            <img class="avatar-frame__photo" src="/assets/images/hotspots/mariana-portrait.webp" alt="Mariana" />
          </div>
          <div class="pres-subtitle-copy">
            <div class="pres-subtitle-meta">
              <span class="pres-status-text" data-status-text>Modo Presentación</span>
              <div class="pres-meta-actions">
                <button type="button" class="mini-pill-btn" data-pres-lang>ES</button>
                <button type="button" class="mini-pill-btn is-on" data-pres-voice>🔊</button>
              </div>
            </div>
            <p class="pres-subtitle-text" data-subtitle-text aria-live="polite"></p>
          </div>
        </div>

        <div class="pres-director glass-panel">
          <div class="pres-countdown-track">
            <div class="pres-countdown-fill" data-countdown-fill></div>
          </div>

          <div class="pres-chapters" data-chapters role="tablist" aria-label="Capítulos del recorrido"></div>

          <div class="pres-controls">
            <button type="button" class="pres-ctrl-btn" data-prev title="Capítulo anterior (←)">⏮</button>
            <button type="button" class="pres-ctrl-btn pres-ctrl-btn--primary" data-pause title="Pausar / Reanudar (Espacio)">❚❚ Pausar</button>
            <button type="button" class="pres-ctrl-btn" data-next title="Siguiente capítulo (→)">⏭</button>
            <button type="button" class="pres-ctrl-btn pres-ctrl-btn--accent" data-ask title="Hacer una pregunta a Mariana sin perder el tour">✦ Preguntar</button>
            <button type="button" class="pres-ctrl-btn pres-ctrl-btn--accent" data-cinema title="Ver Cinemática Histórica 1817">🎬 1817</button>
            <button type="button" class="pres-ctrl-btn" data-era title="Alternar Hoy / 1820 (Tecla T)">1820</button>
            <button type="button" class="pres-ctrl-btn" data-fs title="Pantalla completa (Tecla F)">⛶</button>
            <button type="button" class="pres-ctrl-btn pres-ctrl-btn--exit" data-exit title="Salir del Modo Presentación (Esc)">✕</button>
          </div>
        </div>
      </div>
    `;

    host.appendChild(this.root);

    this.pipCard = this.require('[data-pip]');
    this.pipImg = this.require<HTMLImageElement>('[data-pip-img]');
    this.pipTitle = this.require('[data-pip-title]');
    this.pipSub = this.require('[data-pip-sub]');
    this.subtitleBar = this.require('[data-pres-bottom]');
    this.avatarFrame = this.require('[data-pres-avatar]');
    this.subtitleText = this.require('[data-subtitle-text]');
    this.statusTextEl = this.require('[data-status-text]');
    this.langBtn = this.require<HTMLButtonElement>('[data-pres-lang]');
    this.voiceBtn = this.require<HTMLButtonElement>('[data-pres-voice]');
    this.pauseBtn = this.require<HTMLButtonElement>('[data-pause]');
    this.eraBtn = this.require<HTMLButtonElement>('[data-era]');
    this.chaptersEl = this.require('[data-chapters]');
    this.countdownFill = this.require('[data-countdown-fill]');
    this.resumePill = this.require<HTMLButtonElement>('[data-resume-pill]');

    this.buildChapters();
    this.bindEvents();
  }

  public updateSnapshot(snapshot: PresentationSnapshot): void {
    const active = snapshot.status !== 'inactive';
    this.root.hidden = !active;
    if (!active) return;

    const isAsking = snapshot.status === 'asking';
    this.subtitleBar.hidden = isAsking;
    this.resumePill.hidden = !isAsking;

    this.statusTextEl.textContent = snapshot.statusText;
    this.root.dataset.presState = snapshot.status;

    const isPaused = snapshot.status === 'paused' || isAsking;
    this.pauseBtn.textContent = isPaused ? '▶ Reanudar' : '❚❚ Pausar';

    // Progreso de cuenta regresiva (3s -> 0s)
    if (snapshot.status === 'chapter-prompt' && snapshot.countdownSec !== null) {
      const pct = Math.max(0, Math.min(100, ((3 - snapshot.countdownSec + 1) / 3) * 100));
      this.countdownFill.style.width = `${pct}%`;
    } else {
      this.countdownFill.style.width = '0%';
    }

    // Actualiza barra de capítulos 01..06
    const btns = this.chaptersEl.querySelectorAll<HTMLButtonElement>('[data-space-id]');
    btns.forEach((btn, idx) => {
      btn.classList.toggle('is-current', idx === snapshot.spaceIndex);
      btn.classList.toggle('is-done', idx < snapshot.spaceIndex);
    });

    // Tarjeta Spotlight PiP
    this.currentHotspot = snapshot.spotlightHotspot;
    if (!isAsking && snapshot.spotlightHotspot && snapshot.spotlightHotspot.imageUrl) {
      this.pipImg.src = snapshot.spotlightHotspot.imageUrl;
      this.pipImg.alt = snapshot.spotlightHotspot.title;
      this.pipImg.style.objectPosition = snapshot.spotlightHotspot.imagePosition ?? '50% 45%';
      this.pipTitle.textContent = snapshot.spotlightHotspot.title;
      this.pipSub.textContent = snapshot.spotlightHotspot.subtitle;
      this.pipCard.hidden = false;
    } else {
      this.pipCard.hidden = true;
    }
  }

  public updateSpeech(info: {
    text: string;
    lang: GuideLanguage;
    voiceLevel: number;
    voiceEnabled: boolean;
  }): void {
    this.subtitleText.textContent = info.text ? `«${info.text}»` : '';
    this.langBtn.textContent = info.lang.toUpperCase();
    this.voiceBtn.textContent = info.voiceEnabled ? '🔊' : '🔇';
    this.voiceBtn.classList.toggle('is-on', info.voiceEnabled);
    this.avatarFrame.style.setProperty('--voice-level', info.voiceLevel.toFixed(2));
    this.avatarFrame.classList.toggle('is-speaking', info.voiceLevel > 0.08);
  }

  public updateEra(period: TimePeriod): void {
    this.eraBtn.textContent = period === '1820' ? 'Hoy' : '1820';
    this.eraBtn.classList.toggle('is-era-1820', period === '1820');
  }

  public dispose(): void {
    this.root.remove();
  }

  private buildChapters(): void {
    this.chaptersEl.innerHTML = '';
    for (const space of this.spaces) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pres-chapter-btn';
      btn.dataset.spaceId = space.id;
      btn.title = `${String(space.order).padStart(2, '0')} · ${space.name}`;
      btn.textContent = `${String(space.order).padStart(2, '0')} · ${space.name.split(' ')[0] ?? ''}`;
      btn.addEventListener('click', () => this.callbacks.onJumpToSpace(space.id));
      this.chaptersEl.appendChild(btn);
    }
  }

  private bindEvents(): void {
    this.root.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    this.require('[data-prev]').addEventListener('click', () => this.callbacks.onPrev());
    this.pauseBtn.addEventListener('click', () => this.callbacks.onTogglePause());
    this.require('[data-next]').addEventListener('click', () => this.callbacks.onNext());
    this.require('[data-ask]').addEventListener('click', () => this.callbacks.onAskHere());
    this.require('[data-cinema]').addEventListener('click', () => this.callbacks.onOpenCinematic1817());
    this.eraBtn.addEventListener('click', () => this.callbacks.onToggleEra());
    this.langBtn.addEventListener('click', () => this.callbacks.onToggleLanguage());
    this.voiceBtn.addEventListener('click', () => this.callbacks.onToggleVoice());
    this.require('[data-fs]').addEventListener('click', () => this.callbacks.onToggleFullscreen());
    this.require('[data-exit]').addEventListener('click', () => this.callbacks.onExit());
    this.resumePill.addEventListener('click', () => this.callbacks.onResumeFromAsk());
    this.require('[data-pip-detail]').addEventListener('click', () => {
      if (this.currentHotspot) {
        this.callbacks.onOpenHotspotDetail(this.currentHotspot);
      }
    });
  }

  private require<T extends HTMLElement = HTMLElement>(selector: string): T {
    const el = this.root.querySelector<T>(selector);
    if (!el) throw new Error(`Elemento faltante en PresentationHud: ${selector}`);
    return el;
  }
}
