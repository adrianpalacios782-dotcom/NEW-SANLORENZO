import { HERITAGE_QUIZ_QUESTIONS, type Space, type Tour } from '@visor/shared';
import { trackAnalyticsEvent } from '../core/analyticsClient.js';

export interface PassportModalCallbacks {
  onSelectSpace: (spaceId: string) => void;
  onOpenEcosystem: () => void;
}

/**
 * PassportModal — Pasaporte Cultural Chapaco con:
 * 1. Plano Arquitectónico Interactivo SVG de la Casa del Moto Méndez (6 nodos).
 * 2. Desafío Educativo 1820 (3 preguntas verificadas -> Insignia «Guardián Chapaco»).
 * 3. Generador de Postal Digital PNG (1080×1350) que estampa sellos e insignia.
 */
export class PassportModal {
  private readonly root: HTMLElement;
  private readonly progressText: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly floorplanBox: HTMLElement;
  private readonly stampsRow: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly quizBody: HTMLElement;
  private readonly postcardBtn: HTMLButtonElement;
  private readonly tabMapPanel: HTMLElement;
  private readonly tabQuizPanel: HTMLElement;
  private readonly tabBtns: NodeListOf<HTMLButtonElement>;
  private readonly tour: Tour;
  private readonly callbacks: PassportModalCallbacks;

  private lastActiveSpaceId = '';
  private lastVisitedIds: ReadonlySet<string> = new Set();
  private readonly quizAnswers = new Map<string, number>();
  private guardianUnlocked = false;
  private quizTracked = false;

  constructor(host: HTMLElement, tour: Tour, callbacks: PassportModalCallbacks) {
    this.tour = tour;
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.className = 'overlay-modal';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Pasaporte Cultural Casa del Moto Méndez');

    this.root.innerHTML = `
      <div class="overlay-card glass-panel">
        <div class="overlay-card__header">
          <div>
            <h2 class="overlay-card__title">Pasaporte Cultural Chapaco</h2>
            <p class="space-row__sub" data-passport-progress></p>
          </div>
          <button type="button" class="overlay-card__close" data-close aria-label="Cerrar">✕</button>
        </div>

        <div class="modal-tabs" role="tablist">
          <button type="button" class="modal-tab is-active" data-ptab="map" role="tab" aria-selected="true">
            🗺 Plano y Salas
          </button>
          <button type="button" class="modal-tab" data-ptab="quiz" role="tab" aria-selected="false">
            🎓 Desafío 1820
          </button>
        </div>

        <div data-ppanel="map">
          <div class="floorplan-box" data-floorplan></div>

          <div class="passport-bar" aria-hidden="true">
            <div class="passport-bar__fill" data-passport-fill></div>
          </div>

          <div class="passport-stamps" data-passport-stamps></div>

          <div class="spaces-list" data-spaces-list></div>
        </div>

        <div data-ppanel="quiz" hidden>
          <div data-quiz-body></div>
        </div>

        <div class="passport-footer">
          <button type="button" class="primary-action-btn" data-postcard-btn>
            ⬇ Descargar Postal Digital (PNG)
          </button>
          <button type="button" class="secondary-action-btn" data-ecosystem-btn>
            🗺 Ver Red Patrimonial de Tarija · QR y Datos
          </button>
        </div>
      </div>
    `;

    host.appendChild(this.root);

    this.progressText = this.root.querySelector<HTMLElement>('[data-passport-progress]')!;
    this.progressFill = this.root.querySelector<HTMLElement>('[data-passport-fill]')!;
    this.floorplanBox = this.root.querySelector<HTMLElement>('[data-floorplan]')!;
    this.stampsRow = this.root.querySelector<HTMLElement>('[data-passport-stamps]')!;
    this.listEl = this.root.querySelector<HTMLElement>('[data-spaces-list]')!;
    this.quizBody = this.root.querySelector<HTMLElement>('[data-quiz-body]')!;
    this.postcardBtn = this.root.querySelector<HTMLButtonElement>('[data-postcard-btn]')!;
    this.tabMapPanel = this.root.querySelector<HTMLElement>('[data-ppanel="map"]')!;
    this.tabQuizPanel = this.root.querySelector<HTMLElement>('[data-ppanel="quiz"]')!;
    this.tabBtns = this.root.querySelectorAll<HTMLButtonElement>('[data-ptab]');

    this.root.querySelector('[data-close]')?.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (ev) => {
      if (ev.target === this.root) this.close();
    });

    this.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.ptab === 'quiz' ? 'quiz' : 'map';
        this.switchTab(target);
      });
    });

    this.root.querySelector('[data-ecosystem-btn]')?.addEventListener('click', () => {
      this.close();
      this.callbacks.onOpenEcosystem();
    });

    this.postcardBtn.addEventListener('click', () => {
      void this.exportPostcardPng();
    });

    this.renderQuiz();
  }

  public open(activeSpaceId: string, visitedIds: ReadonlySet<string>): void {
    this.lastActiveSpaceId = activeSpaceId;
    this.lastVisitedIds = new Set(visitedIds);
    const total = this.tour.spaces.length;
    const count = visitedIds.size;
    const pct = Math.round((count / Math.max(1, total)) * 100);

    const guardianTag = this.guardianUnlocked ? ' · 🏅 Guardián 1820' : '';
    this.progressText.textContent =
      count >= total
        ? `★ ¡Recorrido completado! ${count}/${total}${guardianTag}`
        : `${count} / ${total} ambientes explorados (${pct}%)${guardianTag}`;
    this.progressFill.style.width = `${pct}%`;

    this.renderFloorplan(activeSpaceId, visitedIds);

    this.stampsRow.innerHTML = this.tour.spaces
      .map((s) => {
        const stamped = visitedIds.has(s.id);
        return `
          <span class="stamp-chip ${stamped ? 'is-stamped' : ''}" title="${s.name}">
            ${stamped ? '★' : String(s.order).padStart(2, '0')}
          </span>
        `;
      })
      .join('');

    this.listEl.innerHTML = '';
    for (const space of this.tour.spaces) {
      this.listEl.appendChild(this.buildSpaceRow(space, activeSpaceId, visitedIds.has(space.id)));
    }

    this.root.hidden = false;
  }

  public close(): void {
    this.root.hidden = true;
  }

  public dispose(): void {
    this.root.remove();
  }

  private switchTab(tab: 'map' | 'quiz'): void {
    const isQuiz = tab === 'quiz';
    this.tabMapPanel.hidden = isQuiz;
    this.tabQuizPanel.hidden = !isQuiz;
    this.tabBtns.forEach((b) => {
      const active = b.dataset.ptab === tab;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    if (isQuiz) this.renderQuiz();
  }

  /**
   * Plano arquitectónico esquemático SVG de la Casa del Moto Méndez (< 2 KB).
   * Permite orientarse espacialmente y saltar a cualquier ambiente en 1 toque.
   */
  private renderFloorplan(activeSpaceId: string, visitedIds: ReadonlySet<string>): void {
    const W = 320;
    const H = 166;
    const toPx = (s: Space): { cx: number; cy: number } => ({
      cx: Math.round((s.mapCoord.x / 100) * (W - 44) + 22),
      cy: Math.round((s.mapCoord.y / 100) * (H - 36) + 18),
    });

    const byId = new Map(this.tour.spaces.map((s) => [s.id, s]));
    const drawnEdges = new Set<string>();
    const edgeLines: string[] = [];

    for (const space of this.tour.spaces) {
      const p1 = toPx(space);
      for (const adjId of space.adjacentSpaceIds) {
        const pairKey = [space.id, adjId].sort().join('|');
        if (drawnEdges.has(pairKey)) continue;
        drawnEdges.add(pairKey);
        const adj = byId.get(adjId);
        if (!adj) continue;
        const p2 = toPx(adj);
        edgeLines.push(
          `<line x1="${p1.cx}" y1="${p1.cy}" x2="${p2.cx}" y2="${p2.cy}" stroke="rgba(200,155,84,0.34)" stroke-width="1.5" stroke-dasharray="3 3" />`
        );
      }
    }

    const nodeMarkup = this.tour.spaces
      .map((space) => {
        const { cx, cy } = toPx(space);
        const isCurrent = space.id === activeSpaceId;
        const visited = visitedIds.has(space.id);
        const fill = isCurrent ? '#C89B54' : visited ? 'rgba(200,155,84,0.35)' : 'rgba(255,255,255,0.12)';
        const stroke = isCurrent ? '#FAF6F0' : visited ? '#C89B54' : 'rgba(255,255,255,0.35)';
        const label = space.name.split(' ')[0] ?? '';

        return `
          <g class="fp-node ${isCurrent ? 'is-current' : ''}" data-fp-space="${space.id}" role="button" tabindex="0" aria-label="Ir a ${space.name}">
            ${
              isCurrent
                ? `<circle cx="${cx}" cy="${cy}" r="15" fill="rgba(200,155,84,0.22)" />`
                : ''
            }
            <circle cx="${cx}" cy="${cy}" r="10.5" fill="${fill}" stroke="${stroke}" stroke-width="1.5" />
            <text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${
              isCurrent ? '#120E0A' : '#FAF6F0'
            }">${String(space.order).padStart(2, '0')}</text>
            <text x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="8.5" font-weight="600" fill="${
              isCurrent ? '#F5DFB7' : 'rgba(247,243,236,0.75)'
            }">${label}</text>
          </g>
        `;
      })
      .join('');

    this.floorplanBox.innerHTML = `
      <div class="floorplan-head">
        <span>Planta Arquitectónica · Toca un ambiente</span>
        <span class="floorplan-legend">● Estás aquí</span>
      </div>
      <svg class="floorplan-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plano interactivo de Casa del Moto Méndez">
        <!-- Silueta arquitectónica estilizada (crujías, patio central y jardín) -->
        <rect x="16" y="14" width="288" height="138" rx="14" fill="rgba(255,255,255,0.03)" stroke="rgba(200,155,84,0.24)" stroke-width="1" />
        <rect x="128" y="42" width="88" height="58" rx="8" fill="rgba(200,155,84,0.06)" stroke="rgba(200,155,84,0.2)" stroke-dasharray="2 2" />
        <circle cx="172" cy="71" r="10" fill="rgba(72,199,142,0.14)" />
        <rect x="228" y="18" width="72" height="54" rx="8" fill="rgba(72,199,142,0.07)" />
        ${edgeLines.join('')}
        ${nodeMarkup}
      </svg>
    `;

    this.floorplanBox.querySelectorAll<SVGGElement>('[data-fp-space]').forEach((node) => {
      const go = (): void => {
        const targetId = node.dataset.fpSpace;
        if (!targetId) return;
        this.close();
        this.callbacks.onSelectSpace(targetId);
      };
      node.addEventListener('click', go);
      node.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          go();
        }
      });
    });
  }

  private renderQuiz(): void {
    const total = HERITAGE_QUIZ_QUESTIONS.length;
    let correctCount = 0;
    for (const q of HERITAGE_QUIZ_QUESTIONS) {
      if (this.quizAnswers.get(q.id) === q.correctIndex) correctCount += 1;
    }

    const answeredAll = this.quizAnswers.size >= total;
    if (answeredAll && correctCount >= 2 && !this.guardianUnlocked) {
      this.guardianUnlocked = true;
      if (!this.quizTracked) {
        this.quizTracked = true;
        trackAnalyticsEvent({
          type: 'quiz_completed',
          label: `${correctCount}/${total}`,
        });
      }
      if (this.lastActiveSpaceId) {
        this.progressText.textContent = `${this.lastVisitedIds.size} / ${this.tour.spaces.length} ambientes · 🏅 Guardián 1820`;
      }
    }

    const bannerHtml = this.guardianUnlocked
      ? `
        <div class="quiz-badge-banner">
          <strong>🏅 ¡Insignia Desbloqueada: Guardián de la Historia Chapaca!</strong>
          <p>Puntaje: ${correctCount}/${total}. Esta insignia se estampará automáticamente en tu Postal Digital PNG.</p>
        </div>
      `
      : `
        <p class="quiz-intro">
          Responde al menos 2 de ${total} preguntas verificadas del archivo histórico para estampar la insignia <strong>🏅 Guardián 1820</strong> en tu postal.
        </p>
      `;

    const questionsHtml = HERITAGE_QUIZ_QUESTIONS.map((q, qIdx) => {
      const chosen = this.quizAnswers.get(q.id);
      const answered = chosen !== undefined;
      const optionsHtml = q.options
        .map((opt, optIdx) => {
          const isChosen = chosen === optIdx;
          const isRight = optIdx === q.correctIndex;
          let cls = 'quiz-opt';
          if (answered && isRight) cls += ' is-correct';
          else if (answered && isChosen && !isRight) cls += ' is-wrong';
          return `<button type="button" class="${cls}" data-qid="${q.id}" data-oidx="${optIdx}">${opt}</button>`;
        })
        .join('');

      const expHtml = answered
        ? `<p class="quiz-exp">${q.explanation} <span>(${q.source.archive})</span></p>`
        : '';

      return `
        <div class="quiz-card">
          <p class="quiz-q">${qIdx + 1}. ${q.prompt}</p>
          <div class="quiz-opts">${optionsHtml}</div>
          ${expHtml}
        </div>
      `;
    }).join('');

    this.quizBody.innerHTML = `${bannerHtml}${questionsHtml}`;

    this.quizBody.querySelectorAll<HTMLButtonElement>('[data-qid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qid = btn.dataset.qid;
        const oidx = Number(btn.dataset.oidx);
        if (!qid || Number.isNaN(oidx)) return;
        this.quizAnswers.set(qid, oidx);
        this.renderQuiz();
      });
    });
  }

  private buildSpaceRow(space: Space, activeSpaceId: string, visited: boolean): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `space-row ${space.id === activeSpaceId ? 'is-current' : ''}`;
    const thumbMarkup = space.thumbnailUrl
      ? `<img class="space-row__thumb" src="${space.thumbnailUrl}" alt="${space.name}" loading="lazy" />`
      : '';
    btn.innerHTML = `
      <div class="space-row__lead">
        ${thumbMarkup}
        <div>
          <span class="space-row__name">${String(space.order).padStart(2, '0')} · ${space.name}</span>
          <span class="space-row__sub">${space.eraTitle1820}</span>
        </div>
      </div>
      ${
        visited
          ? '<span class="space-row__badge">★ Sellado</span>'
          : '<span class="space-row__badge space-row__badge--pending">Pendiente</span>'
      }
    `;
    btn.addEventListener('click', () => {
      this.close();
      this.callbacks.onSelectSpace(space.id);
    });
    return btn;
  }

  private async exportPostcardPng(): Promise<void> {
    const prevLabel = this.postcardBtn.textContent ?? '';
    this.postcardBtn.textContent = 'Generando postal HD...';
    this.postcardBtn.disabled = true;

    try {
      const width = 1080;
      const height = 1350;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#161311');
      bg.addColorStop(1, '#0B0B0D');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(200, 155, 84, 0.55)';
      ctx.lineWidth = 3;
      ctx.strokeRect(38, 38, width - 76, height - 76);

      const img = await this.loadImage(
        this.tour.metadata.coverImageUrl ?? '/assets/images/intro-fachada.webp'
      );
      if (img) {
        const frameX = 68;
        const frameY = 148;
        const frameW = width - 136;
        const frameH = 580;
        const scale = Math.max(frameW / img.width, frameH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(frameX, frameY, frameW, frameH);
        ctx.clip();
        ctx.drawImage(
          img,
          frameX + (frameW - drawW) * 0.5,
          frameY + (frameH - drawH) * 0.5,
          drawW,
          drawH
        );
        ctx.restore();

        ctx.strokeStyle = '#C89B54';
        ctx.lineWidth = 2;
        ctx.strokeRect(frameX, frameY, frameW, frameH);
      }

      ctx.fillStyle = '#C89B54';
      ctx.font = '600 24px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SAN LORENZO TE CONQUISTA · PATRIMONIO DE TARIJA', width / 2, 106);

      ctx.fillStyle = '#F7F3EC';
      ctx.font = '700 54px Georgia, serif';
      ctx.fillText(this.tour.metadata.title, width / 2, 815);

      ctx.fillStyle = 'rgba(247, 243, 236, 0.78)';
      ctx.font = '400 26px Inter, Segoe UI, sans-serif';
      ctx.fillText('Pasaporte Cultural Digital · Recorrido 360° (1820)', width / 2, 864);

      // Insignia educativa dorada si completó el Desafío 1820
      if (this.guardianUnlocked) {
        ctx.fillStyle = 'rgba(200, 155, 84, 0.22)';
        ctx.strokeStyle = '#E0B265';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(width / 2 - 280, 888, 560, 48, 24);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#F5DFB7';
        ctx.font = '700 23px Inter, Segoe UI, sans-serif';
        ctx.fillText('★ GUARDIÁN DE LA HISTORIA CHAPACA · 1820 ★', width / 2, 920);
      }

      const total = this.tour.spaces.length;
      const visitedCount = this.lastVisitedIds.size;
      const startX = width / 2 - ((total - 1) * 116) / 2;
      const stampY = 1018;

      this.tour.spaces.forEach((space, i) => {
        const cx = startX + i * 116;
        const stamped = this.lastVisitedIds.has(space.id);
        ctx.beginPath();
        ctx.arc(cx, stampY, 38, 0, Math.PI * 2);
        ctx.fillStyle = stamped ? 'rgba(200, 155, 84, 0.25)' : 'rgba(255, 255, 255, 0.05)';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = stamped ? '#C89B54' : 'rgba(255, 255, 255, 0.2)';
        ctx.stroke();

        ctx.fillStyle = stamped ? '#F5DFB7' : 'rgba(247, 243, 236, 0.45)';
        ctx.font = '700 26px Inter, Segoe UI, sans-serif';
        ctx.fillText(stamped ? '★' : String(space.order).padStart(2, '0'), cx, stampY + 9);
      });

      ctx.fillStyle = '#C89B54';
      ctx.font = '600 30px Inter, Segoe UI, sans-serif';
      ctx.fillText(`${visitedCount} de ${total} ambientes históricos explorados`, width / 2, 1126);

      const dateStr = new Intl.DateTimeFormat('es-BO', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(new Date());
      ctx.fillStyle = 'rgba(247, 243, 236, 0.62)';
      ctx.font = '400 22px Inter, Segoe UI, sans-serif';
      ctx.fillText(`San Lorenzo, Tarija · Bolivia · ${dateStr}`, width / 2, 1192);

      ctx.fillStyle = 'rgba(200, 155, 84, 0.72)';
      ctx.font = '500 20px Inter, Segoe UI, sans-serif';
      ctx.fillText('VISOR DE BOLSILLO · RED PATRIMONIAL DE TARIJA', width / 2, 1258);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!blob) return;

      const file = new File([blob], 'postal-casa-moto-mendez.png', { type: 'image/png' });
      const navShare = navigator as Navigator & {
        canShare?: (data: { files: File[] }) => boolean;
        share?: (data: { files: File[]; title: string; text: string }) => Promise<void>;
      };

      if (typeof navShare.share === 'function' && navShare.canShare?.({ files: [file] })) {
        await navShare.share({
          files: [file],
          title: 'Pasaporte Cultural · Casa del Moto Méndez',
          text: `Exploré ${visitedCount}/${total} ambientes de la Casa del Moto Méndez en San Lorenzo, Tarija.`,
        });
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'postal-casa-moto-mendez.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }

      trackAnalyticsEvent({
        type: 'postcard_download',
        label: `${visitedCount}/${total}${this.guardianUnlocked ? ' · Guardián' : ''}`,
      });

      this.postcardBtn.textContent = '✓ Postal descargada';
      setTimeout(() => {
        this.postcardBtn.textContent = prevLabel;
      }, 2000);
    } catch {
      this.postcardBtn.textContent = prevLabel;
    } finally {
      this.postcardBtn.disabled = false;
    }
  }

  private loadImage(url: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }
}
