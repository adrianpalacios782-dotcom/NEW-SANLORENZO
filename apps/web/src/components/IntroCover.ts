export interface IntroCoverOptions {
  title: string;
  subtitle: string;
  coverImageUrl: string;
  spaceCount: number;
  onStart: () => void;
  onStartAutoTour: () => void;
  onOpenEcosystem: () => void;
}

/**
 * IntroCover — Portada editorial de gala (Primera impresión en 5 segundos).
 *
 * Muestra la fotografía real `intro-fachada.webp` a pantalla completa mientras
 * el motor WebGL precarga la primera panorámica en segundo plano. Al tocar
 * "Iniciar Recorrido 360°", desbloquea audio/síntesis de voz del navegador
 * con gesto de usuario y disuelve suavemente hacia la escena interactiva.
 */
export class IntroCover {
  private readonly root: HTMLElement;
  private dismissed = false;

  constructor(host: HTMLElement, options: IntroCoverOptions) {
    this.root = document.createElement('section');
    this.root.className = 'intro-cover';
    this.root.setAttribute('aria-label', 'Portada de bienvenida Casa del Moto Méndez');
    this.root.innerHTML = `
      <div class="intro-cover__backdrop" style="background-image: url('${options.coverImageUrl}')"></div>
      <div class="intro-cover__scrim" aria-hidden="true"></div>

      <div class="intro-cover__content">
        <div class="intro-cover__badge glass-panel">
          <span class="intro-cover__badge-dot" aria-hidden="true"></span>
          <span>San Lorenzo te Conquista · Patrimonio de Tarija</span>
        </div>

        <div class="intro-cover__hero">
          <p class="intro-cover__eyebrow">VISOR DE BOLSILLO · EXPERIENCIA 360°</p>
          <h1 class="intro-cover__title">${options.title}</h1>
          <p class="intro-cover__subtitle">${options.subtitle}</p>

          <div class="intro-cover__metrics" aria-label="Características del recorrido">
            <span>${options.spaceCount} Ambientes HD</span>
            <span>·</span>
            <span>Viaje 1820</span>
            <span>·</span>
            <span>Guía IA ES / EN</span>
          </div>

          <div class="intro-cover__actions">
            <button type="button" class="intro-btn intro-btn--primary" id="intro-start-btn">
              <span>✦ Iniciar Recorrido 360°</span>
            </button>
            <button type="button" class="intro-btn intro-btn--tour glass-panel" id="intro-autotour-btn">
              <span>▶ Modo Presentación (Tour Guiado)</span>
            </button>
            <button type="button" class="intro-btn intro-btn--ghost glass-panel" id="intro-ecosystem-btn">
              <span>🗺 Red Patrimonial Tarija · QR y Datos</span>
            </button>
          </div>
        </div>

        <p class="intro-cover__foot">
          Arquitectura Antigravedad · 0% GPU en reposo · Optimizado para móvil y WebXR
        </p>
      </div>
    `;

    host.appendChild(this.root);

    const startBtn = this.root.querySelector<HTMLButtonElement>('#intro-start-btn');
    const autoTourBtn = this.root.querySelector<HTMLButtonElement>('#intro-autotour-btn');
    const ecoBtn = this.root.querySelector<HTMLButtonElement>('#intro-ecosystem-btn');

    startBtn?.addEventListener('click', () => {
      this.dismiss();
      options.onStart();
    });

    autoTourBtn?.addEventListener('click', () => {
      this.dismiss();
      options.onStartAutoTour();
    });

    ecoBtn?.addEventListener('click', () => {
      options.onOpenEcosystem();
    });
  }

  public dismiss(): void {
    if (this.dismissed) return;
    this.dismissed = true;
    this.root.classList.add('is-hidden');
    setTimeout(() => this.root.remove(), 340);
  }
}
