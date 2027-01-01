import {
  CanvasTexture,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import type { Hotspot, PortalLink, TimePeriod } from '@visor/shared';

export interface HotspotLayerCallbacks {
  onSelectHotspot: (hotspot: Hotspot) => void;
  onSelectPortal: (portal: PortalLink) => void;
  /** Disparado solo cuando cambia el hotspot en el foco de mirada central */
  onGazeChange: (hotspot: Hotspot | null) => void;
}

interface ProjectedHotspotNode {
  hotspot: Hotspot;
  el: HTMLButtonElement;
  worldPos: Vector3;
  collider: Mesh;
  xrSprite: Sprite;
}

interface ProjectedPortalNode {
  portal: PortalLink;
  el: HTMLButtonElement;
  worldPos: Vector3;
}

const CENTER_NDC = new Vector2(0, 0);

/**
 * HotspotLayer — Proyección 3D → DOM con Raycaster + Modo Híbrido WebXR.
 *
 * - En modo pantalla normal (`immersive === false`): proyecta pines y portales
 *   en DOM usando `transform: translate3d(...)` (compositing GPU puro sin reflow).
 * - En modo gafas WebXR (`immersive === true`): oculta la capa DOM (invisible en VR
 *   estéreo) y activa sprites 3D ligeros dentro de la escena seleccionables por mirada.
 * - Incluye detección de foco central (gaze) con Raycaster y ángulo umbral que avisa
 *   al motor on-demand SOLO cuando el foco cambia.
 */
export class HotspotLayer {
  private readonly container: HTMLElement;
  private readonly scene: Scene;
  private readonly callbacks: HotspotLayerCallbacks;

  private readonly raycaster = new Raycaster();
  private readonly xrGroup = new Group();
  private readonly colliderGroup = new Group();
  private readonly tempVec = new Vector3();
  private readonly camDir = new Vector3();
  private readonly toTarget = new Vector3();

  private readonly hotspotNodes: ProjectedHotspotNode[] = [];
  private readonly portalNodes: ProjectedPortalNode[] = [];

  private readonly sharedColliderGeom = new SphereGeometry(1.15, 8, 8);
  private readonly sharedColliderMat = new MeshBasicMaterial({ visible: false });
  private readonly spriteTexture: CanvasTexture;

  private immersive = false;
  private currentPeriod: TimePeriod = '1820';
  private focusedHotspotId: string | null = null;

  constructor(container: HTMLElement, scene: Scene, callbacks: HotspotLayerCallbacks) {
    this.container = container;
    this.scene = scene;
    this.callbacks = callbacks;

    this.xrGroup.name = 'HotspotXRSprites';
    this.xrGroup.visible = false;
    this.colliderGroup.name = 'HotspotRayColliders';

    this.scene.add(this.xrGroup);
    this.scene.add(this.colliderGroup);

    this.spriteTexture = this.createReticleSpriteTexture();
  }

  public setSpaceData(
    hotspots: readonly Hotspot[],
    portals: readonly PortalLink[],
    period: TimePeriod
  ): void {
    this.clearNodes();
    this.currentPeriod = period;
    this.focusedHotspotId = null;
    this.callbacks.onGazeChange(null);

    for (const hotspot of hotspots) {
      if (!hotspot.periods.includes(period)) continue;
      this.mountHotspot(hotspot);
    }

    for (const portal of portals) {
      this.mountPortal(portal);
    }
  }

  public setPeriod(
    allHotspots: readonly Hotspot[],
    portals: readonly PortalLink[],
    period: TimePeriod
  ): void {
    if (this.currentPeriod === period) return;
    this.setSpaceData(allHotspots, portals, period);
  }

  /**
   * Alterna limpiamente entre DOM (móvil/desktop) y Sprites 3D (WebXR inmersivo).
   */
  public setImmersive(immersive: boolean): void {
    this.immersive = immersive;
    this.container.hidden = immersive;
    this.xrGroup.visible = immersive;
  }

  /**
   * Ejecutado únicamente dentro de los frames on-demand de RenderLoop.
   * Proyecta coordenadas 3D a píxeles de pantalla y actualiza el foco central.
   */
  public updateProjection(
    camera: PerspectiveCamera,
    viewportWidth: number,
    viewportHeight: number
  ): void {
    camera.getWorldDirection(this.camDir);

    let bestFocused: Hotspot | null = null;
    let bestAngleDeg = Infinity;

    // 1. Raycast central para precisión en modo mirada / WebXR
    this.raycaster.setFromCamera(CENTER_NDC, camera);
    const gazeHits = this.raycaster.intersectObjects(this.colliderGroup.children, false);
    const rayHitId = (gazeHits[0]?.object.userData as { hotspotId?: string } | undefined)?.hotspotId;

    for (const node of this.hotspotNodes) {
      this.toTarget.copy(node.worldPos).sub(camera.position).normalize();
      const dot = MathUtils.clamp(this.camDir.dot(this.toTarget), -1, 1);
      const angleDeg = MathUtils.radToDeg(Math.acos(dot));

      const isRayHit = rayHitId === node.hotspot.id;
      if ((isRayHit || angleDeg <= node.hotspot.gazeThresholdDeg) && angleDeg < bestAngleDeg) {
        bestAngleDeg = angleDeg;
        bestFocused = node.hotspot;
      }

      if (!this.immersive) {
        this.projectToElement(node.worldPos, node.el, camera, viewportWidth, viewportHeight);
      } else {
        const isFocused = bestFocused?.id === node.hotspot.id;
        const scale = isFocused ? 1.55 : 1.15;
        node.xrSprite.scale.set(scale, scale, 1);
      }
    }

    if (!this.immersive) {
      for (const portalNode of this.portalNodes) {
        this.projectToElement(
          portalNode.worldPos,
          portalNode.el,
          camera,
          viewportWidth,
          viewportHeight,
          true
        );
      }
    }

    const nextFocusedId = bestFocused?.id ?? null;
    if (nextFocusedId !== this.focusedHotspotId) {
      this.focusedHotspotId = nextFocusedId;
      for (const node of this.hotspotNodes) {
        node.el.classList.toggle('is-focused', node.hotspot.id === nextFocusedId);
      }
      this.callbacks.onGazeChange(bestFocused);
    }
  }

  /**
   * Raycast explícito al tocar el canvas 3D (útil en WebXR o si se toca el objeto 3D).
   */
  public pickAtPointer(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    camera: PerspectiveCamera
  ): Hotspot | null {
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, camera);
    const hits = this.raycaster.intersectObjects(this.colliderGroup.children, false);
    const hitId = (hits[0]?.object.userData as { hotspotId?: string } | undefined)?.hotspotId;
    if (!hitId) return null;
    const match = this.hotspotNodes.find((n) => n.hotspot.id === hitId);
    if (match) {
      this.callbacks.onSelectHotspot(match.hotspot);
      return match.hotspot;
    }
    return null;
  }

  public dispose(): void {
    this.clearNodes();
    this.scene.remove(this.xrGroup);
    this.scene.remove(this.colliderGroup);
    this.sharedColliderGeom.dispose();
    this.sharedColliderMat.dispose();
    this.spriteTexture.dispose();
  }

  private mountHotspot(hotspot: Hotspot): void {
    const worldPos = new Vector3(hotspot.position.x, hotspot.position.y, hotspot.position.z);

    // Marcador DOM ligero (píldora editorial con retícula bronce)
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `visor-pin ${hotspot.antiGravityFragment ? 'visor-pin--fragment' : ''}`;
    btn.setAttribute('aria-label', `${hotspot.title}: ${hotspot.subtitle}`);
    btn.innerHTML = `
      <span class="visor-pin__ring" aria-hidden="true">
        <span class="visor-pin__dot"></span>
      </span>
      <span class="visor-pin__label">${this.escapeHtml(hotspot.title)}</span>
    `;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onSelectHotspot(hotspot);
    });
    this.container.appendChild(btn);

    // Collider invisible para Raycaster 3D
    const collider = new Mesh(this.sharedColliderGeom, this.sharedColliderMat);
    collider.position.copy(worldPos);
    collider.userData = { hotspotId: hotspot.id };
    this.colliderGroup.add(collider);

    // Sprite 3D ligero exclusivo para sesiones WebXR
    const spriteMat = new SpriteMaterial({
      map: this.spriteTexture,
      transparent: true,
      depthTest: false,
    });
    const xrSprite = new Sprite(spriteMat);
    xrSprite.position.copy(worldPos);
    xrSprite.scale.set(1.15, 1.15, 1);
    this.xrGroup.add(xrSprite);

    this.hotspotNodes.push({ hotspot, el: btn, worldPos, collider, xrSprite });
  }

  private mountPortal(portal: PortalLink): void {
    const worldPos = new Vector3(portal.position.x, portal.position.y, portal.position.z);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'visor-portal visor-portal--floor';
    btn.setAttribute('aria-label', `Caminar hacia ${portal.label}`);
    btn.innerHTML = `
      <span class="visor-portal__disc" aria-hidden="true">
        <span class="visor-portal__pulse"></span>
        <span class="visor-portal__step">👣</span>
      </span>
      <span class="visor-portal__label">${this.escapeHtml(portal.label)}</span>
    `;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onSelectPortal(portal);
    });
    this.container.appendChild(btn);

    this.portalNodes.push({ portal, el: btn, worldPos });
  }

  private projectToElement(
    worldPos: Vector3,
    el: HTMLElement,
    camera: PerspectiveCamera,
    width: number,
    height: number,
    scaleByDistance = false
  ): void {
    this.tempVec.copy(worldPos).project(camera);
    const inFront = this.tempVec.z < 1 && this.tempVec.z > -1;
    const x = (this.tempVec.x * 0.5 + 0.5) * width;
    const y = (-this.tempVec.y * 0.5 + 0.5) * height;
    const insideBounds = x >= -60 && x <= width + 60 && y >= -40 && y <= height + 40;

    if (!inFront || !insideBounds) {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      return;
    }

    el.style.opacity = '1';
    el.style.pointerEvents = 'auto';

    if (scaleByDistance) {
      const dist = Math.max(4, camera.position.distanceTo(worldPos));
      const scale = MathUtils.clamp(12 / dist, 0.85, 1.32);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      return;
    }

    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
  }

  private clearNodes(): void {
    for (const node of this.hotspotNodes) {
      node.el.remove();
      this.colliderGroup.remove(node.collider);
      this.xrGroup.remove(node.xrSprite);
      node.xrSprite.material.dispose();
    }
    this.hotspotNodes.length = 0;

    for (const portalNode of this.portalNodes) {
      portalNode.el.remove();
    }
    this.portalNodes.length = 0;
  }

  private createReticleSpriteTexture(): CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.strokeStyle = '#C89B54';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(64, 64, 46, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(200, 155, 84, 0.24)';
      ctx.beginPath();
      ctx.arc(64, 64, 34, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#F7EFE2';
      ctx.beginPath();
      ctx.arc(64, 64, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
