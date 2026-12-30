import { CASA_MOTO_MENDEZ_TOUR, TARIJA_ECOSYSTEM_SITES } from '@visor/shared';
import { renderQrToSvg } from '../core/QrCode.js';

export interface DemoShowcaseCallbacks {
  onSelectActiveTour: () => void;
  onRequestInstallPwa?: () => void;
}

interface NetworkInfoResponse {
  lanIp: string | null;
  lanIps: string[];
  publicUrl: string | null;
}

interface AnalyticsSummaryDto {
  totalEvents: number;
  uniqueSessions: number;
  spaceVisits: Record<string, number>;
  era1820Activations: number;
  languageCounts: { es: number; en: number };
  postcardsGenerated: number;
  autoToursStarted: number;
  quizzesCompleted: number;
  totalQuestions: number;
  topQuestions: Array<{ question: string; count: number }>;
  topHotspots: Array<{ title: string; count: number }>;
}

/**
 * DemoShowcaseModal — Red Patrimonial de Tarija + QR Móvil Real + Analítica Municipal en Vivo.
 *
 * Incluye dos pestañas limpias:
 * 1. «QR y Red Tarija»: QR Wi-Fi/HTTPS automático para el celular del Alcalde + visión multi-sitio.
 * 2. «📊 Datos Alcaldía»: métricas reales en vivo del backend (salas más visitadas, preguntas
 *    frecuentes a Mariana, uso de 1820, idiomas ES/EN y postales descargadas).
 */
export class DemoShowcaseModal {
  private readonly root: HTMLElement;
  private readonly qrBox: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly urlInput: HTMLInputElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly ipChipsEl: HTMLElement;
  private readonly tabNetworkPanel: HTMLElement;
  private readonly tabAnalyticsPanel: HTMLElement;
  private readonly tabBtns: NodeListOf<HTMLButtonElement>;
  private readonly analyticsBody: HTMLElement;
  private readonly installPwaBtn: HTMLButtonElement;
  private networkLoaded = false;

  constructor(host: HTMLElement, callbacks: DemoShowcaseCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'overlay-modal';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Red Patrimonial de Tarija, QR y Datos Municipales');

    const sitesHtml = TARIJA_ECOSYSTEM_SITES.map(
      (site) => `
        <div class="eco-card ${site.status === 'active' ? 'is-active' : ''}">
          <div class="eco-card__head">
            <strong class="eco-card__title">${site.title}</strong>
            <span class="eco-card__badge">${site.badge}</span>
          </div>
          <p class="eco-card__loc">${site.location}</p>
          <p class="eco-card__tag">${site.tagline}</p>
          ${
            site.status === 'active'
              ? '<button type="button" class="primary-action-btn eco-card__cta" data-launch-active>✦ Explorar Recorrido Activo</button>'
              : ''
          }
        </div>
      `
    ).join('');

    this.root.innerHTML = `
      <div class="overlay-card glass-panel">
        <div class="overlay-card__header">
          <div>
            <h2 class="overlay-card__title">Red Patrimonial de Tarija</h2>
            <p class="space-row__sub">Acceso móvil QR · Escalabilidad · Inteligencia turística</p>
          </div>
          <button type="button" class="overlay-card__close" data-close aria-label="Cerrar">✕</button>
        </div>

        <div class="modal-tabs" role="tablist">
          <button type="button" class="modal-tab is-active" data-tab="network" role="tab" aria-selected="true">
            🗺 QR y Red Tarija
          </button>
          <button type="button" class="modal-tab" data-tab="analytics" role="tab" aria-selected="false">
            📊 Datos Alcaldía
          </button>
        </div>

        <div data-panel="network">
          <div class="qr-panel">
            <div class="qr-panel__svg" data-qr-box></div>
            <div class="qr-panel__info">
              <strong class="qr-panel__title">Escanear con celular</strong>
              <p class="qr-panel__status" data-qr-status>Detectando dirección Wi-Fi accesible...</p>
              <div class="qr-panel__chips" data-ip-chips></div>
              <div class="qr-panel__url-row">
                <input type="url" class="guide-input" data-qr-input aria-label="URL del código QR" />
                <button type="button" class="narrate-btn" data-copy-url>Copiar</button>
              </div>
            </div>
          </div>

          <button type="button" class="secondary-action-btn pwa-install-btn" data-install-pwa hidden>
            📲 Instalar como App en este dispositivo (PWA Offline)
          </button>

          <div class="eco-grid">${sitesHtml}</div>
        </div>

        <div data-panel="analytics" hidden>
          <div class="analytics-toolbar">
            <span class="space-row__sub">Métricas reales registradas en esta sesión</span>
            <button type="button" class="narrate-btn" data-refresh-analytics>↻ Actualizar</button>
          </div>
          <div data-analytics-body>
            <p class="space-row__sub">Cargando indicadores turísticos...</p>
          </div>
        </div>
      </div>
    `;

    host.appendChild(this.root);

    this.qrBox = this.root.querySelector<HTMLElement>('[data-qr-box]')!;
    this.statusEl = this.root.querySelector<HTMLElement>('[data-qr-status]')!;
    this.urlInput = this.root.querySelector<HTMLInputElement>('[data-qr-input]')!;
    this.copyBtn = this.root.querySelector<HTMLButtonElement>('[data-copy-url]')!;
    this.ipChipsEl = this.root.querySelector<HTMLElement>('[data-ip-chips]')!;
    this.tabNetworkPanel = this.root.querySelector<HTMLElement>('[data-panel="network"]')!;
    this.tabAnalyticsPanel = this.root.querySelector<HTMLElement>('[data-panel="analytics"]')!;
    this.tabBtns = this.root.querySelectorAll<HTMLButtonElement>('[data-tab]');
    this.analyticsBody = this.root.querySelector<HTMLElement>('[data-analytics-body]')!;
    this.installPwaBtn = this.root.querySelector<HTMLButtonElement>('[data-install-pwa]')!;

    this.initQrUrl();

    this.root.querySelector('[data-close]')?.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (ev) => {
      if (ev.target === this.root) this.close();
    });

    this.root.querySelector('[data-launch-active]')?.addEventListener('click', () => {
      this.close();
      callbacks.onSelectActiveTour();
    });

    this.installPwaBtn.addEventListener('click', () => {
      callbacks.onRequestInstallPwa?.();
    });

    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab === 'analytics' ? 'analytics' : 'network';
        this.switchTab(target);
      });
    });

    this.root.querySelector('[data-refresh-analytics]')?.addEventListener('click', () => {
      void this.loadAnalyticsSummary();
    });

    this.urlInput.addEventListener('input', () => {
      const value = this.urlInput.value.trim();
      if (value.length >= 4) {
        this.refreshQr(value);
        this.updateStatusForUrl(value);
      }
    });

    this.copyBtn.addEventListener('click', () => {
      void navigator.clipboard?.writeText(this.urlInput.value.trim()).then(() => {
        this.copyBtn.textContent = '✓ Copiado';
        setTimeout(() => {
          this.copyBtn.textContent = 'Copiar';
        }, 1600);
      });
    });
  }

  public setPwaInstallAvailable(available: boolean): void {
    this.installPwaBtn.hidden = !available;
  }

  public open(initialTab: 'network' | 'analytics' = 'network'): void {
    this.root.hidden = false;
    this.switchTab(initialTab);
    if (!this.networkLoaded) {
      void this.resolveReachableMobileUrl();
    }
  }

  public close(): void {
    this.root.hidden = true;
  }

  public dispose(): void {
    this.root.remove();
  }

  private switchTab(tab: 'network' | 'analytics'): void {
    const isAnalytics = tab === 'analytics';
    this.tabNetworkPanel.hidden = isAnalytics;
    this.tabAnalyticsPanel.hidden = !isAnalytics;
    this.tabBtns.forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    if (isAnalytics) {
      void this.loadAnalyticsSummary();
    }
  }

  private async loadAnalyticsSummary(): Promise<void> {
    try {
      const res = await fetch('/api/analytics/summary');
      if (!res.ok) throw new Error('ANALYTICS_UNAVAILABLE');
      const data = (await res.json()) as AnalyticsSummaryDto;
      this.renderAnalytics(data);
    } catch {
      this.analyticsBody.innerHTML =
        '<p class="space-row__sub">Conecta el servidor API para ver métricas turísticas en vivo.</p>';
    }
  }

  private renderAnalytics(data: AnalyticsSummaryDto): void {
    const maxVisits = Math.max(
      1,
      ...CASA_MOTO_MENDEZ_TOUR.spaces.map((s) => data.spaceVisits[s.id] ?? 0)
    );

    const roomsBars = CASA_MOTO_MENDEZ_TOUR.spaces
      .map((space) => {
        const count = data.spaceVisits[space.id] ?? 0;
        const pct = Math.round((count / maxVisits) * 100);
        return `
          <div class="stat-bar-row">
            <div class="stat-bar-row__meta">
              <span>${String(space.order).padStart(2, '0')} · ${space.name}</span>
              <strong>${count}</strong>
            </div>
            <div class="stat-bar-track">
              <div class="stat-bar-fill" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');

    const questionsList =
      data.topQuestions.length > 0
        ? data.topQuestions
            .map(
              (q) =>
                `<li><span>«${this.escapeHtml(q.question)}»</span><strong>${q.count}</strong></li>`
            )
            .join('')
        : '<li><span>Aún no se registran preguntas en esta sesión.</span></li>';

    this.analyticsBody.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <span class="kpi-card__val">${data.uniqueSessions}</span>
          <span class="kpi-card__lbl">Visitantes</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-card__val">${data.totalQuestions}</span>
          <span class="kpi-card__lbl">Preguntas IA</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-card__val">${data.era1820Activations}</span>
          <span class="kpi-card__lbl">Viajes 1820</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-card__val">${data.postcardsGenerated}</span>
          <span class="kpi-card__lbl">Postales PNG</span>
        </div>
      </div>

      <div class="analytics-section">
        <h3 class="analytics-section__title">Ambientes más visitados (en vivo)</h3>
        ${roomsBars}
      </div>

      <div class="analytics-section">
        <h3 class="analytics-section__title">Preguntas frecuentes · ES: ${data.languageCounts.es} · EN: ${data.languageCounts.en} · Desafíos 1820: ${data.quizzesCompleted ?? 0}</h3>
        <ul class="analytics-list">${questionsList}</ul>
      </div>
    `;
  }

  private initQrUrl(): void {
    if (typeof window === 'undefined') return;
    const current = window.location.origin + '/';
    this.urlInput.value = current;
    this.refreshQr(current);
    this.updateStatusForUrl(current);
  }

  private async resolveReachableMobileUrl(): Promise<void> {
    this.networkLoaded = true;
    if (typeof window === 'undefined') return;

    const { hostname, protocol, port } = window.location;
    const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';

    if (!isLocalhost) {
      const url = `${protocol}//${hostname}${port ? `:${port}` : ''}/`;
      this.applyUrl(url);
      return;
    }

    try {
      const res = await fetch('/api/network-info');
      if (!res.ok) throw new Error('NETWORK_INFO_FAILED');
      const info = (await res.json()) as NetworkInfoResponse;

      const portSuffix = port ? `:${port}` : '';
      const bestUrl = info.publicUrl
        ? info.publicUrl
        : info.lanIp
          ? `http://${info.lanIp}${portSuffix}/`
          : window.location.origin + '/';

      this.applyUrl(bestUrl);

      if (info.lanIps.length > 1) {
        this.ipChipsEl.innerHTML = '';
        for (const ip of info.lanIps.slice(0, 3)) {
          const ipUrl = `http://${ip}${portSuffix}/`;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mini-pill-btn';
          btn.textContent = ip;
          btn.addEventListener('click', () => this.applyUrl(ipUrl));
          this.ipChipsEl.appendChild(btn);
        }
      }
    } catch {
      this.statusEl.textContent =
        'Escribe la IP Wi-Fi de esta PC (ej. http://192.168.0.15:5173/) para abrir en tu celular.';
    }
  }

  private applyUrl(url: string): void {
    this.urlInput.value = url;
    this.refreshQr(url);
    this.updateStatusForUrl(url);
  }

  private updateStatusForUrl(url: string): void {
    if (/localhost|127\.0\.0\.1/i.test(url)) {
      this.statusEl.textContent =
        '⚠ localhost solo abre en esta PC. Usa tu IP Wi-Fi o un enlace público HTTPS.';
      this.statusEl.classList.add('is-warn');
      this.statusEl.classList.remove('is-ok');
    } else if (/^https:\/\//i.test(url)) {
      this.statusEl.textContent = '✓ Enlace público global listo para cualquier celular.';
      this.statusEl.classList.add('is-ok');
      this.statusEl.classList.remove('is-warn');
    } else {
      this.statusEl.textContent =
        '✓ Listo para escanear: conecta el celular al mismo Wi-Fi y apunta la cámara.';
      this.statusEl.classList.add('is-ok');
      this.statusEl.classList.remove('is-warn');
    }
  }

  private refreshQr(url: string): void {
    this.qrBox.innerHTML = renderQrToSvg(url);
  }

  private escapeHtml(v: string): string {
    return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}
