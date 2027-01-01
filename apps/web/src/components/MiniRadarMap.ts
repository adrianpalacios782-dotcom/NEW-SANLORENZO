import { MathUtils } from 'three';
import type { Space } from '@visor/shared';

export interface MiniRadarCallbacks {
  onOpenFullMap: () => void;
}

const CORRIDOR_PAIRS: ReadonlyArray<[string, string]> = [
  ['fachada-principal', 'galeria-reliquias'],
  ['galeria-reliquias', 'dormitorio-historico'],
  ['dormitorio-historico', 'balcon-mirador'],
  ['galeria-reliquias', 'patio-principal'],
  ['patio-principal', 'jardin-pozo'],
];

/**
 * MiniRadarMap — Radar espacial compacto en vivo (SVG puro, 0 KB de descarga).
 *
 * Muestra en tiempo real en qué ambiente de la Casa del Moto Méndez estás y un cono
 * direccional que gira exactamente con tu mirada (arrastre o giroscopio 3D).
 * Solo actualiza un atributo `transform` durante frames activos -> 0% overhead en reposo.
 */
export class MiniRadarMap {
  private readonly root: HTMLButtonElement;
  private readonly coneGroup: SVGGElement;
  private readonly nodeMap = new Map<string, SVGCircleElement>();
  private readonly coordsBySpace = new Map<string, { x: number; y: number }>();

  private activeSpaceId = '';
  private lastDeg = Number.NaN;

  constructor(host: HTMLElement, spaces: readonly Space[], callbacks: MiniRadarCallbacks) {
    this.root = document.createElement('button');
    this.root.type = 'button';
    this.root.className = 'mini-radar glass-panel';
    this.root.setAttribute('aria-label', 'Abrir plano completo de la Casa del Moto Méndez');
    this.root.title = 'Tu ubicación y dirección · Toca para abrir el plano completo';

    for (const s of spaces) {
      this.coordsBySpace.set(s.id, { x: s.mapCoord.x, y: s.mapCoord.y });
    }

    const linesSvg = CORRIDOR_PAIRS.map(([aId, bId]) => {
      const a = this.coordsBySpace.get(aId);
      const b = this.coordsBySpace.get(bId);
      if (!a || !b) return '';
      return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" class="mini-radar__link" />`;
    }).join('');

    const nodesSvg = spaces
      .map(
        (s) =>
          `<circle cx="${s.mapCoord.x}" cy="${s.mapCoord.y}" r="3.4" class="mini-radar__node" data-radar-space="${s.id}" />`
      )
      .join('');

    this.root.innerHTML = `
      <svg class="mini-radar__svg" viewBox="0 0 100 94" aria-hidden="true">
        <rect x="6" y="6" width="88" height="82" rx="10" class="mini-radar__house" />
        ${linesSvg}
        <g class="mini-radar__cone-group" data-radar-cone>
          <path d="M 0 0 L -11 -22 A 24 24 0 0 1 11 -22 Z" class="mini-radar__cone" />
          <circle cx="0" cy="0" r="4.6" class="mini-radar__player" />
        </g>
        ${nodesSvg}
      </svg>
    `;

    this.root.addEventListener('click', (ev) => {
      ev.stopPropagation();
      callbacks.onOpenFullMap();
    });
    this.root.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    host.appendChild(this.root);

    const coneEl = this.root.querySelector<SVGGElement>('[data-radar-cone]');
    if (!coneEl) {
      throw new Error('No se pudo inicializar el cono direccional de MiniRadarMap.');
    }
    this.coneGroup = coneEl;

    for (const s of spaces) {
      const circle = this.root.querySelector<SVGCircleElement>(`[data-radar-space="${s.id}"]`);
      if (circle) this.nodeMap.set(s.id, circle);
    }
  }

  public setSpace(spaceId: string, visitedIds: ReadonlySet<string>): void {
    this.activeSpaceId = spaceId;
    this.lastDeg = Number.NaN;
    for (const [id, circle] of this.nodeMap) {
      circle.classList.toggle('is-active', id === spaceId);
      circle.classList.toggle('is-visited', visitedIds.has(id));
    }
  }

  /**
   * Actualiza la orientación del cono de mirada (en radianes de cámara Three.js).
   * Evita escribir al DOM si el ángulo cambió menos de 0.5°.
   */
  public updateOrientation(yawRad: number): void {
    const coord = this.coordsBySpace.get(this.activeSpaceId);
    if (!coord) return;
    const deg = Math.round(-MathUtils.radToDeg(yawRad) * 2) / 2;
    if (deg === this.lastDeg) return;
    this.lastDeg = deg;
    this.coneGroup.setAttribute('transform', `translate(${coord.x} ${coord.y}) rotate(${deg})`);
  }

  public setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  public dispose(): void {
    this.root.remove();
  }
}
