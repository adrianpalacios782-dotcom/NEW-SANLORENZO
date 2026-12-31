import {
  MathUtils,
  Mesh,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import {
  CASA_MOTO_MENDEZ_TOUR,
  MOTO_MENDEZ_CINEMATIC_SCENES,
  getSpaceById,
  type Hotspot,
  type Space,
  type TimePeriod,
} from '@visor/shared';
import { BottomDrawer } from './components/BottomDrawer.js';
import { Cinematic1817Player } from './components/Cinematic1817Player.js';
import { DemoShowcaseModal } from './components/DemoShowcaseModal.js';
import { HotspotLayer } from './components/HotspotLayer.js';
import { IntroCover } from './components/IntroCover.js';
import { PassportModal } from './components/PassportModal.js';
import { PresentationHud } from './components/PresentationHud.js';
import { TimeSlider } from './components/TimeSlider.js';
import { trackAnalyticsEvent } from './core/analyticsClient.js';
import {
  AutoTourController,
  type PresentationSnapshot,
} from './core/AutoTourController.js';
import { CameraArController } from './core/CameraArController.js';
import { GyroController } from './core/GyroController.js';
import {
  createPanoramaGeometry,
  createPanoramaShaderMaterial,
} from './core/PanoramaShader.js';
import { RenderLoop } from './core/RenderLoop.js';
import { StepWalkDetector } from './core/StepWalkDetector.js';
import { TextureCache } from './core/TextureCache.js';

/**
 * VisorDeBolsilloApp — Ensamblado raíz de la arquitectura "Sistema Antigravedad".
 *
 * Principios verificables:
 * - 0% GPU en reposo: RenderLoop ejecuta 0 FPS cuando no hay arrastre, transición GLSL (<300ms)
 *   ni cambio de foco de mirada.
 * - Precarga predictiva: TextureCache decodifica con `createImageBitmap()` las salas vecinas.
 * - Aislamiento de errores: cualquier excepción en WebGL muestra recuperación limpia.
 */
class VisorDeBolsilloApp {
  private readonly tour = CASA_MOTO_MENDEZ_TOUR;
  private activeSpace: Space;
  private activePeriod: TimePeriod = 'present';
  private readonly visitedSpaces = new Set<string>();

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly panoramaMesh: Mesh;
  private readonly renderLoop: RenderLoop;
  private readonly textureCache: TextureCache;
  private readonly shaderBundle = createPanoramaShaderMaterial();
  private readonly hotspotLayer: HotspotLayer;
  private readonly timeSlider: TimeSlider;
  private readonly bottomDrawer: BottomDrawer;
  private readonly passportModal: PassportModal;
  private readonly demoShowcaseModal: DemoShowcaseModal;
  private readonly introCover: IntroCover;
  private readonly gyroController: GyroController;
  private readonly cameraAr: CameraArController;
  private readonly stepWalk: StepWalkDetector;
  private readonly autoTour: AutoTourController;
  private readonly presentationHud: PresentationHud;
  private readonly cinematicPlayer: Cinematic1817Player;
  private deferredInstallPrompt: { prompt: () => Promise<void> } | null = null;
  private arModeActive = false;
  private arPortalImmersed = false;
  private arPortalSteps = 0;

  // Estado de cámara esférica controlada por arrastre + inercia acotada
  private yawRad = 0;
  private pitchRad = 0;
  private velYaw = 0;
  private velPitch = 0;
  private isPointerDown = false;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerLastX = 0;
  private pointerLastY = 0;
  private activeTransitionAbort: AbortController | null = null;
  private currentGazeHotspot: Hotspot | null = null;
  private selectedModalHotspot: Hotspot | null = null;

  // Referencias DOM
  private readonly modePillText: HTMLElement;
  private readonly fpsPill: HTMLElement;
  private readonly fpsText: HTMLElement;
  private readonly hudToggleBtn: HTMLButtonElement;
  private readonly hudToggleLabel: HTMLElement;
  private readonly bottomStack: HTMLElement;
  private readonly miniDock: HTMLElement;
  private readonly miniToggleEraBtn: HTMLButtonElement;
  private readonly presentBtn: HTMLButtonElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly arHud: HTMLElement;
  private readonly arStatusEl: HTMLElement;
  private readonly arNoteEl: HTMLElement;
  private readonly arOpacitySlider: HTMLInputElement;
  private readonly gyroBtn: HTMLButtonElement;
  private readonly ecoBtn: HTMLButtonElement;
  private readonly vrBtn: HTMLButtonElement;
  private panelsHidden = false;
  private readonly centerReticle: HTMLElement;
  private readonly gazeCard: HTMLButtonElement;
  private readonly gazeCardTitle: HTMLElement;
  private readonly gazeCardSub: HTMLElement;
  private readonly hotspotModal: HTMLElement;
  private readonly hotspotModalTitle: HTMLElement;
  private readonly hotspotModalImg: HTMLImageElement;
  private readonly hotspotModalMeta: HTMLElement;
  private readonly hotspotModalDesc: HTMLElement;
  private readonly hotspotModalNote: HTMLElement;
  private readonly hotspotModalSources: HTMLElement;

  constructor() {
    const defaultSpace =
      getSpaceById(this.tour, this.tour.metadata.defaultSpaceId) ?? this.tour.spaces[0];
    if (!defaultSpace) {
      throw new Error('El tour no contiene salas configuradas.');
    }
    this.activeSpace = defaultSpace;
    this.visitedSpaces.add(defaultSpace.id);

    this.canvas = this.requireEl<HTMLCanvasElement>('#visor-canvas');
    const hotspotContainer = this.requireEl<HTMLElement>('#hotspot-layer');
    const bottomStack = this.requireEl<HTMLElement>('#bottom-stack');

    this.modePillText = this.requireEl('#mode-pill-text');
    this.fpsPill = this.requireEl('#fps-pill');
    this.fpsText = this.requireEl('#fps-text');
    this.hudToggleBtn = this.requireEl<HTMLButtonElement>('#hud-toggle-btn');
    this.hudToggleLabel = this.requireEl('#hud-toggle-label');
    this.bottomStack = bottomStack;
    this.miniDock = this.requireEl('#mini-dock');
    this.miniToggleEraBtn = this.requireEl<HTMLButtonElement>('#mini-toggle-era');
    this.presentBtn = this.requireEl<HTMLButtonElement>('#present-btn');
    this.arBtn = this.requireEl<HTMLButtonElement>('#ar-btn');
    this.arHud = this.requireEl('#ar-hud');
    this.arStatusEl = this.requireEl('#ar-status');
    this.arNoteEl = this.requireEl('#ar-note');
    this.arOpacitySlider = this.requireEl<HTMLInputElement>('#ar-opacity-slider');
    this.gyroBtn = this.requireEl<HTMLButtonElement>('#gyro-btn');
    this.ecoBtn = this.requireEl<HTMLButtonElement>('#eco-btn');
    this.vrBtn = this.requireEl<HTMLButtonElement>('#vr-btn');
    this.centerReticle = this.requireEl('#center-reticle');
    this.gazeCard = this.requireEl<HTMLButtonElement>('#gaze-card');
    this.gazeCardTitle = this.requireEl('#gaze-card-title');
    this.gazeCardSub = this.requireEl('#gaze-card-sub');
    this.hotspotModal = this.requireEl('#hotspot-modal');
    this.hotspotModalTitle = this.requireEl('#hotspot-modal-title');
    this.hotspotModalImg = this.requireEl<HTMLImageElement>('#hotspot-modal-img');
    this.hotspotModalMeta = this.requireEl('#hotspot-modal-meta');
    this.hotspotModalDesc = this.requireEl('#hotspot-modal-desc');
    this.hotspotModalNote = this.requireEl('#hotspot-modal-note');
    this.hotspotModalSources = this.requireEl('#hotspot-modal-sources');

    // 1. Renderer WebGL de alta nitidez (alpha:true permite composición sobre cámara AR sin perder 0 FPS)
    this.renderer = new WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x0e0e10, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.xr.enabled = true;
    this.shaderBundle.uniforms.uViewportAspect.value =
      window.innerWidth / Math.max(1, window.innerHeight);

    // 2. Escena + Malla panorámica adaptada a la proyección real de la fotografía
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(
      defaultSpace.initialCamera.fovDeg,
      window.innerWidth / window.innerHeight,
      0.1,
      100
    );
    this.camera.rotation.order = 'YXZ';

    const initialGeom = createPanoramaGeometry(defaultSpace.projection);
    this.panoramaMesh = new Mesh(initialGeom, this.shaderBundle.material);
    this.scene.add(this.panoramaMesh);

    this.textureCache = new TextureCache({
      maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(),
    });

    // 3. Capa híbrida de hotspots (DOM + Raycaster + Sprites 3D en WebXR)
    this.hotspotLayer = new HotspotLayer(hotspotContainer, this.scene, {
      onSelectHotspot: (hotspot) => this.openHotspotModal(hotspot),
      onSelectPortal: (portal) => void this.navigateToSpace(portal.targetSpaceId),
      onGazeChange: (hotspot) => this.handleGazeFocusChange(hotspot),
    });

    // 4. Motor On-Demand (0 FPS en reposo)
    this.renderLoop = new RenderLoop({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      onBeforeRender: () => {
        this.applyCameraOrientation();
        this.hotspotLayer.updateProjection(this.camera, window.innerWidth, window.innerHeight);
      },
      onTelemetry: ({ fps, isIdle }) => {
        this.fpsPill.classList.toggle('is-active', !isIdle);
        this.fpsText.textContent = isIdle ? '0 FPS · Reposo' : `${fps} FPS`;
      },
    });

    // 5. Componentes móviles ergonómicos en zona de pulgar
    this.timeSlider = new TimeSlider(
      bottomStack,
      {
        onMixChange: (mix) => {
          this.shaderBundle.uniforms.uEraMix.value = mix;
          this.shaderBundle.uniforms.uTime.value = performance.now() * 0.001;
          this.renderLoop.markDirty('glsl-transition');
        },
        onPeriodCommit: (period, targetMix) => this.commitTimePeriod(period, targetMix),
      },
      this.activePeriod
    );

    this.bottomDrawer = new BottomDrawer(bottomStack, {
      tourId: this.tour.metadata.id,
      initialSpace: this.activeSpace,
      initialPeriod: this.activePeriod,
      spaceCount: this.tour.spaces.length,
      guideName: this.tour.metadata.guideName,
      avatarModelUrl: this.tour.metadata.avatarModelUrl,
      callbacks: {
        onOpenSpacesModal: () => this.openSpacesModal(),
        onRestoreGravity: () => this.timeSlider.snapToPeriod('present'),
        onFocusFragment: () => this.focusPrimary1820Fragment(),
        onRequestHideDock: () => this.setPanelsHidden(true),
        onLanguageChange: (language) => trackAnalyticsEvent({ type: 'language_switch', language }),
        onSpeechTelemetry: (info) => this.presentationHud?.updateSpeech(info),
      },
    });

    const appRoot = this.requireEl('#visor-app');

    // 6. Modales ejecutivos: Red Patrimonial + QR offline + Analítica, Pasaporte y Portada de Gala
    this.demoShowcaseModal = new DemoShowcaseModal(appRoot, {
      onSelectActiveTour: () => {
        this.introCover.dismiss();
        this.bottomDrawer.unlockAudio();
      },
      onRequestInstallPwa: () => {
        if (this.deferredInstallPrompt) {
          void this.deferredInstallPrompt.prompt();
          this.deferredInstallPrompt = null;
          this.demoShowcaseModal.setPwaInstallAvailable(false);
        }
      },
    });

    this.passportModal = new PassportModal(appRoot, this.tour, {
      onSelectSpace: (spaceId) => void this.navigateToSpace(spaceId),
      onOpenEcosystem: () => this.demoShowcaseModal.open('network'),
    });

    this.presentationHud = new PresentationHud(appRoot, this.tour.spaces, {
      onPrev: () => void this.autoTour.prevChapter(),
      onTogglePause: () => this.autoTour.togglePause(),
      onNext: () => void this.autoTour.nextChapter(),
      onJumpToSpace: (spaceId) => void this.autoTour.jumpToSpace(spaceId),
      onAskHere: () => this.autoTour.enterAskMode(),
      onResumeFromAsk: () => this.autoTour.resume(),
      onToggleEra: () => {
        const next: TimePeriod = this.activePeriod === '1820' ? 'present' : '1820';
        this.timeSlider.snapToPeriod(next);
      },
      onOpenCinematic1817: () => {
        this.autoTour.pause('Cinemática 1817 en reproducción');
        trackAnalyticsEvent({ type: 'cinematic_1817_play', spaceId: this.activeSpace.id });
        this.cinematicPlayer.play(() => this.autoTour.resume());
      },
      onToggleLanguage: () => this.bottomDrawer.toggleLanguage(),
      onToggleVoice: () => this.bottomDrawer.toggleVoice(),
      onToggleFullscreen: () => void this.toggleFullscreen(),
      onOpenHotspotDetail: (hotspot) => {
        this.autoTour.pause('Inspeccionando pieza · Toca ▶ Reanudar al cerrar');
        this.openHotspotModal(hotspot);
      },
      onExit: () => this.autoTour.stop(),
    });

    this.autoTour = new AutoTourController({
      getSpaces: () => this.tour.spaces,
      getCurrentSpace: () => this.activeSpace,
      focusHotspot: (hotspot, durationMs) => this.focusCameraOnHotspot(hotspot, durationMs),
      startSlowPan: (durationMs) => this.startCinematicPan(durationMs),
      cancelCameraMotion: () => {
        this.renderLoop.cancelTransition('auto-tour-pan');
        this.renderLoop.cancelTransition('focus-hotspot');
      },
      setEraPeriod: (period) => {
        if (this.activePeriod !== period) {
          this.timeSlider.snapToPeriod(period);
        }
      },
      startSpaceNarration: (onDone) => this.bottomDrawer.startNarration(onDone),
      stopNarration: () => this.bottomDrawer.stopNarration(),
      navigateToSpace: (spaceId) => this.navigateToSpace(spaceId),
      onSnapshot: (snapshot) => this.handlePresentationSnapshot(snapshot),
      onCompleteTour: () => this.openSpacesModal(),
    });

    this.cinematicPlayer = new Cinematic1817Player(appRoot, MOTO_MENDEZ_CINEMATIC_SCENES, {
      onComplete: () => {
        this.renderLoop.markDirty('init');
      },
      onSkipTo360: () => {
        if (!this.autoTour.isActive()) {
          this.autoTour.start();
        } else {
          this.autoTour.resume();
        }
      },
      getLanguage: () => this.bottomDrawer.getLanguage(),
      onToggleLanguage: () => this.bottomDrawer.toggleLanguage(),
    });

    this.introCover = new IntroCover(appRoot, {
      title: this.tour.metadata.title,
      subtitle: this.tour.metadata.subtitle,
      coverImageUrl: this.tour.metadata.coverImageUrl ?? '/assets/images/intro-fachada.webp',
      spaceCount: this.tour.spaces.length,
      onStart: () => {
        this.bottomDrawer.unlockAudio();
        this.renderLoop.markDirty('init');
      },
      onStartAutoTour: () => {
        this.bottomDrawer.unlockAudio();
        trackAnalyticsEvent({ type: 'auto_tour_start', spaceId: this.activeSpace.id });
        trackAnalyticsEvent({ type: 'cinematic_1817_play', spaceId: this.activeSpace.id });
        // Arranca con el prólogo cinematográfico 1817 -> disolución al Tour 360°
        this.cinematicPlayer.play(() => this.autoTour.start());
      },
      onOpenEcosystem: () => this.demoShowcaseModal.open('network'),
    });

    // Registro inicial de visita + PWA (Service Worker selectivo + beforeinstallprompt)
    trackAnalyticsEvent({ type: 'space_visit', spaceId: this.activeSpace.id });
    this.setupPwa();

    // 7. Controlador de giroscopio móvil + Cámara AR + Detector de pasos al caminar
    this.gyroController = new GyroController(({ deltaYawRad, deltaPitchRad }) => {
      this.yawRad += deltaYawRad;
      this.pitchRad += deltaPitchRad;
      this.renderLoop.markDirty('pointer');
    });
    if (!GyroController.isSupported()) {
      this.gyroBtn.hidden = true;
    }

    this.cameraAr = new CameraArController(this.requireEl<HTMLVideoElement>('#visor-ar-video'));
    this.stepWalk = new StepWalkDetector({
      onStep: () => this.handleWalkStep(),
    });

    this.bindGlobalEvents();
    this.applyInitialCamera(this.activeSpace);
    this.updateTopModeLabel();

    void this.loadInitialSpace();
  }

  private async loadInitialSpace(): Promise<void> {
    const space = this.activeSpace;
    this.textureCache.setPinnedKeys([
      TextureCache.resolveTextureKey(space, 'present'),
      TextureCache.resolveTextureKey(space, '1820'),
    ]);

    const applyHdUpgrade = (targetPeriod: TimePeriod, hd: import('three').Texture): void => {
      if (this.activeSpace.id !== space.id) return;
      const sharedUrl = space.panoramas.present.mobile1024 === space.panoramas['1820'].mobile1024;
      if (targetPeriod === 'present' || sharedUrl) {
        this.shaderBundle.uniforms.uTexPresent.value = hd;
      }
      if (targetPeriod === '1820' || sharedUrl) {
        this.shaderBundle.uniforms.uTex1820.value = hd;
      }
      this.syncTexelSize(hd);
      this.renderLoop.markDirty('texture-ready');
    };

    const [texPresent, tex1820] = await Promise.all([
      this.textureCache.getPanorama(space, 'present', {
        onUpgradeReady: (hd) => applyHdUpgrade('present', hd),
      }),
      this.textureCache.getPanorama(space, '1820', {
        onUpgradeReady: (hd) => applyHdUpgrade('1820', hd),
      }),
    ]);

    this.shaderBundle.uniforms.uTexPresent.value = texPresent;
    this.shaderBundle.uniforms.uTex1820.value = tex1820;
    this.syncTexelSize(texPresent);
    this.shaderBundle.uniforms.uEraMix.value = this.activePeriod === '1820' ? 1.0 : 0.0;

    this.hotspotLayer.setSpaceData(space.hotspots, space.portals, this.activePeriod);
    this.renderLoop.markDirty('init');
    this.triggerPredictivePreload(space);
  }

  /**
   * Transición cinematográfica GLSL (<260 ms) hacia otra sala usando texturas
   * precargadas con createImageBitmap() en segundo plano.
   */
  public async navigateToSpace(targetSpaceId: string): Promise<void> {
    if (targetSpaceId === this.activeSpace.id) return;
    const nextSpace = getSpaceById(this.tour, targetSpaceId);
    if (!nextSpace) return;

    this.activeTransitionAbort?.abort();
    const controller = new AbortController();
    this.activeTransitionAbort = controller;

    this.textureCache.setPinnedKeys([
      TextureCache.resolveTextureKey(this.activeSpace, 'present'),
      TextureCache.resolveTextureKey(this.activeSpace, '1820'),
      TextureCache.resolveTextureKey(nextSpace, 'present'),
      TextureCache.resolveTextureKey(nextSpace, '1820'),
    ]);

    try {
      let latestPresent: import('three').Texture | null = null;
      let latest1820: import('three').Texture | null = null;
      let transitionCompleted = false;

      const applyNextHdUpgrade = (targetPeriod: TimePeriod, hd: import('three').Texture): void => {
        if (controller.signal.aborted) return;
        const sharedUrl =
          nextSpace.panoramas.present.mobile1024 === nextSpace.panoramas['1820'].mobile1024;
        if (targetPeriod === 'present' || sharedUrl) latestPresent = hd;
        if (targetPeriod === '1820' || sharedUrl) latest1820 = hd;

        if (!transitionCompleted) {
          if (latestPresent) this.shaderBundle.uniforms.uTexNextPresent.value = latestPresent;
          if (latest1820) this.shaderBundle.uniforms.uTexNext1820.value = latest1820;
          this.renderLoop.markDirty('texture-ready');
          return;
        }

        if (this.activeSpace.id !== nextSpace.id) return;
        if (latestPresent) this.shaderBundle.uniforms.uTexPresent.value = latestPresent;
        if (latest1820) this.shaderBundle.uniforms.uTex1820.value = latest1820;
        this.syncTexelSize(hd);
        this.renderLoop.markDirty('texture-ready');
      };

      const [nextPresent, next1820] = await Promise.all([
        this.textureCache.getPanorama(nextSpace, 'present', {
          signal: controller.signal,
          onUpgradeReady: (hd) => applyNextHdUpgrade('present', hd),
        }),
        this.textureCache.getPanorama(nextSpace, '1820', {
          signal: controller.signal,
          onUpgradeReady: (hd) => applyNextHdUpgrade('1820', hd),
        }),
      ]);

      if (controller.signal.aborted) return;
      latestPresent = latestPresent ?? nextPresent;
      latest1820 = latest1820 ?? next1820;

      this.shaderBundle.uniforms.uTexNextPresent.value = latestPresent;
      this.shaderBundle.uniforms.uTexNext1820.value = latest1820;

      // Transición GLSL estrictamente acotada a 260 ms (<300 ms garantizado)
      this.renderLoop.startTransition(
        'room-crossfade',
        260,
        (progress, elapsedSec) => {
          this.shaderBundle.uniforms.uRoomTransition.value = progress;
          this.shaderBundle.uniforms.uTime.value = elapsedSec;
        },
        () => {
          transitionCompleted = true;
          // Actualiza la geometría cilíndrica/esférica a la relación de aspecto exacta de la nueva foto
          const prevGeom = this.panoramaMesh.geometry;
          this.panoramaMesh.geometry = createPanoramaGeometry(nextSpace.projection);
          prevGeom.dispose();

          const finalPresent = latestPresent ?? nextPresent;
          const final1820 = latest1820 ?? next1820;
          this.shaderBundle.uniforms.uTexPresent.value = finalPresent;
          this.shaderBundle.uniforms.uTex1820.value = final1820;
          this.syncTexelSize(finalPresent);
          this.shaderBundle.uniforms.uRoomTransition.value = 0.0;

          this.activeSpace = nextSpace;
          this.visitedSpaces.add(nextSpace.id);
          trackAnalyticsEvent({ type: 'space_visit', spaceId: nextSpace.id });
          this.textureCache.setPinnedKeys([
            TextureCache.resolveTextureKey(nextSpace, 'present'),
            TextureCache.resolveTextureKey(nextSpace, '1820'),
          ]);

          this.applyInitialCamera(nextSpace);
          this.hotspotLayer.setSpaceData(nextSpace.hotspots, nextSpace.portals, this.activePeriod);
          this.bottomDrawer.setSpace(nextSpace, this.activePeriod);
          this.updateTopModeLabel();
          this.renderLoop.markDirty('texture-ready');
          this.triggerPredictivePreload(nextSpace);
        }
      );
    } catch {
      // Ignora cancelaciones cuando el usuario salta rápidamente entre salas
    }
  }

  private commitTimePeriod(period: TimePeriod, targetMix: number): void {
    const startMix = this.shaderBundle.uniforms.uEraMix.value;
    this.activePeriod = period;
    if (period === '1820') {
      trackAnalyticsEvent({
        type: 'era_1820_toggle',
        spaceId: this.activeSpace.id,
        period: '1820',
      });
    }
    this.hotspotLayer.setPeriod(this.activeSpace.hotspots, this.activeSpace.portals, period);
    this.bottomDrawer.setPeriod(period);
    this.updateTopModeLabel();

    this.renderLoop.startTransition('era-snap', 240, (t, elapsedSec) => {
      const eased = 1 - Math.pow(1 - t, 3);
      const currentMix = startMix + (targetMix - startMix) * eased;
      this.shaderBundle.uniforms.uEraMix.value = currentMix;
      this.shaderBundle.uniforms.uTime.value = elapsedSec;
      this.timeSlider.setMixExternally(currentMix);
    });
  }

  private triggerPredictivePreload(space: Space): void {
    const neighbors = space.adjacentSpaceIds
      .map((id) => getSpaceById(this.tour, id))
      .filter((s): s is Space => s !== undefined);
    this.textureCache.preloadAdjacent(neighbors, this.activePeriod);
  }

  private handleGazeFocusChange(hotspot: Hotspot | null): void {
    this.currentGazeHotspot = hotspot;
    this.bottomDrawer.setFocusedHotspot(hotspot?.id ?? null);
    this.centerReticle.classList.toggle('has-focus', hotspot !== null);

    if (hotspot) {
      this.gazeCardTitle.textContent = `• ${hotspot.title} •`;
      this.gazeCardSub.textContent =
        hotspot.antiGravityFragment?.reassemblePrompt ?? hotspot.subtitle;
      this.gazeCard.hidden = false;
    } else {
      this.gazeCard.hidden = true;
    }

    // Dispara exactamente 1 frame de actualización por cambio de foco central
    this.renderLoop.markDirty('gaze-focus');
  }

  private focusPrimary1820Fragment(): void {
    if (this.activePeriod !== '1820') {
      this.timeSlider.snapToPeriod('1820');
    }
    const target =
      this.activeSpace.hotspots.find((h) => h.antiGravityFragment) ??
      this.activeSpace.hotspots[0];
    if (!target) return;

    const targetYaw = Math.atan2(-target.position.x, -target.position.z);
    const horizontalDist = Math.hypot(target.position.x, target.position.z);
    const targetPitch = Math.atan2(target.position.y, Math.max(0.001, horizontalDist));

    const startYaw = this.yawRad;
    const startPitch = this.pitchRad;
    const deltaYaw = Math.atan2(Math.sin(targetYaw - startYaw), Math.cos(targetYaw - startYaw));

    this.renderLoop.startTransition('focus-fragment', 260, (t) => {
      const eased = 1 - Math.pow(1 - t, 3);
      this.yawRad = startYaw + deltaYaw * eased;
      this.pitchRad = startPitch + (targetPitch - startPitch) * eased;
    });
  }

  private syncTexelSize(texture: { image?: unknown }): void {
    const img = texture.image as { width?: number; height?: number } | undefined;
    if (img && img.width && img.height) {
      this.shaderBundle.uniforms.uTexelSize.value.set(1 / img.width, 1 / img.height);
    }
  }

  private applyInitialCamera(space: Space): void {
    this.yawRad = MathUtils.degToRad(space.initialCamera.yawDeg);
    this.pitchRad = MathUtils.degToRad(space.initialCamera.pitchDeg);
    this.syncResponsiveFov(space);
    this.applyCameraOrientation();
  }

  /**
   * Ajusta automáticamente el FOV al aspecto real de la panorámica cilíndrica y del
   * viewport (móvil 9:16 o desktop 16:9) para llenar el 100% sin bordes negros.
   */
  private syncResponsiveFov(space: Space): void {
    const { projection, initialCamera } = space;
    if (projection.type === 'equirectangular') {
      this.camera.fov = initialCamera.fovDeg;
      this.camera.updateProjectionMatrix();
      return;
    }

    const viewportAspect = Math.max(0.35, window.innerWidth / Math.max(1, window.innerHeight));
    const hfovRad = MathUtils.degToRad(projection.hfovDeg);
    const halfVAngle = Math.atan((hfovRad / projection.aspectRatio) * 0.5);

    const maxVfovByHeightDeg = MathUtils.radToDeg(halfVAngle * 2) * 0.96;
    const maxVfovByWidthRad = 2 * Math.atan(Math.tan(hfovRad * 0.5 * 0.96) / viewportAspect);
    const maxVfovByWidthDeg = MathUtils.radToDeg(maxVfovByWidthRad);

    const fittedFov = Math.min(initialCamera.fovDeg, maxVfovByHeightDeg, maxVfovByWidthDeg);
    this.camera.fov = MathUtils.clamp(fittedFov, 34, 82);
    this.camera.updateProjectionMatrix();
  }

  private applyCameraOrientation(): void {
    const { projection } = this.activeSpace;
    if (projection.type === 'cylindrical' && projection.hfovDeg < 355) {
      const hfovRad = MathUtils.degToRad(projection.hfovDeg);
      const vfovRad = MathUtils.degToRad(this.camera.fov);
      const camHfovRad = 2 * Math.atan(Math.tan(vfovRad * 0.5) * this.camera.aspect);
      const halfVAngle = Math.atan((hfovRad / projection.aspectRatio) * 0.5);

      const maxYaw = Math.max(0, (hfovRad - camHfovRad) * 0.5);
      const maxPitch = Math.max(0, halfVAngle - vfovRad * 0.5);

      this.yawRad = MathUtils.clamp(this.yawRad, -maxYaw, maxYaw);
      this.pitchRad = MathUtils.clamp(this.pitchRad, -maxPitch, maxPitch);
    } else {
      this.pitchRad = MathUtils.clamp(this.pitchRad, -1.32, 1.32);
    }

    this.camera.rotation.y = this.yawRad;
    this.camera.rotation.x = this.pitchRad;
  }

  private updateTopModeLabel(): void {
    const orderPrefix = String(this.activeSpace.order).padStart(2, '0');
    this.modePillText.textContent =
      this.activePeriod === '1820'
        ? `${orderPrefix} · Antigravedad 1820 ▾`
        : `${orderPrefix} · ${this.activeSpace.name} ▾`;
    this.miniToggleEraBtn.textContent =
      this.activePeriod === '1820' ? '1820 ⇄ Hoy' : 'Hoy ⇄ 1820';
    this.presentationHud?.updateEra(this.activePeriod);
  }

  private handlePresentationSnapshot(snapshot: PresentationSnapshot): void {
    this.presentationHud.updateSnapshot(snapshot);
    this.presentBtn.classList.toggle('is-active', snapshot.status !== 'inactive');

    if (snapshot.status === 'inactive') {
      // Restaura el estado previo de los paneles normales
      this.bottomStack.hidden = this.panelsHidden;
      this.miniDock.hidden = !this.panelsHidden;
      return;
    }

    if (snapshot.status === 'asking') {
      // Muestra el cajón de Mariana enfocado en la pieza destacada sin salir del tour
      this.bottomStack.hidden = false;
      this.miniDock.hidden = true;
      this.bottomDrawer.setOpen(true);
      this.bottomDrawer.setFocusedHotspot(snapshot.spotlightHotspot?.id ?? null);
      return;
    }

    // Modo cine limpio durante la proyección: oculta TimeSlider y BottomDrawer grandes
    this.bottomStack.hidden = true;
    this.miniDock.hidden = true;
  }

  /**
   * Oculta o muestra el TimeSlider y el BottomDrawer dejando >95% de la escena
   * libre (y destruyendo el contexto WebGL del mini-avatar cuando está oculto).
   */
  private setPanelsHidden(hidden: boolean): void {
    this.panelsHidden = hidden;
    this.bottomStack.hidden = hidden;
    this.miniDock.hidden = !hidden;
    this.bottomDrawer.setOpen(!hidden);
    this.hudToggleBtn.classList.toggle('is-active', hidden);
    this.hudToggleLabel.textContent = hidden ? 'Mostrar' : 'Ocultar';
  }

  private bindGlobalEvents(): void {
    // 1. Arrastre 360° con inercia que se detiene sola -> 0 FPS
    this.canvas.addEventListener('pointerdown', (ev) => {
      // Si el tour está reproduciendo, pasa a pausa (exploración libre) sin perder el capítulo
      const tourState = this.autoTour.getStatus();
      if (tourState === 'playing' || tourState === 'chapter-prompt') {
        this.autoTour.pause('Exploración libre · Toca ▶ Reanudar');
      }
      this.isPointerDown = true;
      this.pointerStartX = ev.clientX;
      this.pointerStartY = ev.clientY;
      this.pointerLastX = ev.clientX;
      this.pointerLastY = ev.clientY;
      this.velYaw = 0;
      this.velPitch = 0;
      this.renderLoop.stopInertia();
      this.canvas.setPointerCapture(ev.pointerId);
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.isPointerDown) return;
      const dx = ev.clientX - this.pointerLastX;
      const dy = ev.clientY - this.pointerLastY;
      this.pointerLastX = ev.clientX;
      this.pointerLastY = ev.clientY;

      const sensitivity = 0.0042;
      this.yawRad += dx * sensitivity;
      this.pitchRad += dy * sensitivity;
      this.velYaw = dx * sensitivity * 24;
      this.velPitch = dy * sensitivity * 24;

      this.renderLoop.markDirty('pointer');
    });

    const onPointerEnd = (ev: PointerEvent): void => {
      if (!this.isPointerDown) return;
      this.isPointerDown = false;
      if (this.canvas.hasPointerCapture(ev.pointerId)) {
        this.canvas.releasePointerCapture(ev.pointerId);
      }

      const movedDist = Math.hypot(
        ev.clientX - this.pointerStartX,
        ev.clientY - this.pointerStartY
      );
      if (movedDist < 6) {
        // Toque corto -> intenta Raycast directo sobre collider de hotspot
        this.hotspotLayer.pickAtPointer(
          ev.clientX,
          ev.clientY,
          this.canvas.getBoundingClientRect(),
          this.camera
        );
        return;
      }

      if (Math.abs(this.velYaw) > 0.03 || Math.abs(this.velPitch) > 0.03) {
        this.renderLoop.startInertia((dtSec) => {
          this.yawRad += this.velYaw * dtSec;
          this.pitchRad += this.velPitch * dtSec;
          const damping = Math.exp(-8.5 * dtSec);
          this.velYaw *= damping;
          this.velPitch *= damping;
          return Math.abs(this.velYaw) > 0.015 || Math.abs(this.velPitch) > 0.015;
        });
      }
    };

    this.canvas.addEventListener('pointerup', onPointerEnd);
    this.canvas.addEventListener('pointercancel', onPointerEnd);

    // 2. Resize responsivo (móvil rotación portrait/landscape)
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.shaderBundle.uniforms.uViewportAspect.value =
        window.innerWidth / Math.max(1, window.innerHeight);
      this.syncResponsiveFov(this.activeSpace);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
      this.renderLoop.markDirty('resize');
    });

    // 3. Controles de HUD
    this.requireEl('#mode-pill').addEventListener('click', () => this.openSpacesModal());
    this.hudToggleBtn.addEventListener('click', () => this.setPanelsHidden(!this.panelsHidden));
    this.requireEl('#mini-open-guide').addEventListener('click', () => this.setPanelsHidden(false));
    this.requireEl('#mini-open-spaces').addEventListener('click', () => this.openSpacesModal());
    this.miniToggleEraBtn.addEventListener('click', () => {
      const next: TimePeriod = this.activePeriod === '1820' ? 'present' : '1820';
      this.timeSlider.snapToPeriod(next);
    });
    this.miniDock.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    window.addEventListener('keydown', (ev) => {
      if (this.cinematicPlayer.isActive()) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const key = ev.key;

      // Atajos de presentador / pasador de diapositivas (Clicker) cuando el Modo Presentación está activo
      if (this.autoTour.isActive()) {
        if (key === 'ArrowRight' || key === 'PageDown') {
          ev.preventDefault();
          void this.autoTour.nextChapter();
          return;
        }
        if (key === 'ArrowLeft' || key === 'PageUp') {
          ev.preventDefault();
          void this.autoTour.prevChapter();
          return;
        }
        if (key === ' ') {
          ev.preventDefault();
          this.autoTour.togglePause();
          return;
        }
        if (key === 'Escape') {
          ev.preventDefault();
          this.autoTour.stop();
          return;
        }
      }

      if (key.toLowerCase() === 'h' && !this.autoTour.isActive()) {
        this.setPanelsHidden(!this.panelsHidden);
      } else if (key.toLowerCase() === 't') {
        const next: TimePeriod = this.activePeriod === '1820' ? 'present' : '1820';
        this.timeSlider.snapToPeriod(next);
      } else if (key.toLowerCase() === 'f') {
        void this.toggleFullscreen();
      }
    });

    this.presentBtn.addEventListener('click', () => {
      this.bottomDrawer.unlockAudio();
      if (this.autoTour.isActive()) {
        this.autoTour.stop();
      } else {
        trackAnalyticsEvent({ type: 'auto_tour_start', spaceId: this.activeSpace.id });
        trackAnalyticsEvent({ type: 'cinematic_1817_play', spaceId: this.activeSpace.id });
        this.cinematicPlayer.play(() => this.autoTour.start());
      }
    });

    this.ecoBtn.addEventListener('click', () => this.demoShowcaseModal.open('network'));
    this.arBtn.addEventListener('click', () => void this.toggleArMode());
    this.requireEl('#ar-exit-btn').addEventListener('click', () => this.exitArMode());
    this.requireEl('#ar-step-btn').addEventListener('click', () => this.stepWalk.triggerManualStep());
    this.requireEl('#ar-portal-toggle').addEventListener('click', () => this.toggleArPortalImmersion());
    this.arOpacitySlider.addEventListener('input', () => {
      const val = Number(this.arOpacitySlider.value) / 100;
      this.shaderBundle.uniforms.uArOpacity.value = MathUtils.clamp(val, 0.2, 1);
      this.renderLoop.markDirty('glsl-transition');
    });
    this.arHud.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.gyroBtn.addEventListener('click', () => {
      void this.gyroController.toggle().then((active) => {
        this.gyroBtn.classList.toggle('is-active', active);
      });
    });

    this.gazeCard.addEventListener('click', () => {
      if (this.currentGazeHotspot) {
        this.openHotspotModal(this.currentGazeHotspot);
      }
    });

    this.requireEl('#hotspot-close-btn').addEventListener('click', () => {
      this.hotspotModal.hidden = true;
    });
    this.hotspotModal.addEventListener('click', (ev) => {
      if (ev.target === this.hotspotModal) this.hotspotModal.hidden = true;
    });

    this.requireEl('#hotspot-ask-btn').addEventListener('click', () => {
      if (!this.selectedModalHotspot) return;
      const hotspot = this.selectedModalHotspot;
      this.hotspotModal.hidden = true;
      this.bottomDrawer.setFocusedHotspot(hotspot.id);
      this.bottomDrawer.askAbout(`Cuéntame en detalle sobre "${hotspot.title}" en este ambiente.`);
    });

    // 4. Modo WebXR inmersivo (oculta todo el DOM y activa sprites 3D en HotspotLayer)
    this.vrBtn.addEventListener('click', () => void this.toggleWebXR());
  }

  private async toggleArMode(): Promise<void> {
    if (this.arModeActive) {
      this.exitArMode();
      return;
    }

    if (this.autoTour.isActive()) {
      this.autoTour.stop();
    }

    this.arModeActive = true;
    this.arPortalImmersed = false;
    this.arPortalSteps = 0;
    this.arBtn.classList.add('is-active');
    this.arHud.hidden = false;
    this.arNoteEl.hidden = true;
    this.setPanelsHidden(true);
    trackAnalyticsEvent({ type: 'ar_camera_start', spaceId: this.activeSpace.id });

    // 1. Intenta WebXR immersive-ar 6DOF si el dispositivo Android ARCore lo soporta
    const xr = navigator.xr;
    if (xr && window.isSecureContext) {
      try {
        const arSupported = await xr.isSessionSupported('immersive-ar');
        if (arSupported) {
          const session = await xr.requestSession('immersive-ar', {
            optionalFeatures: ['local-floor', 'dom-overlay'],
            domOverlay: { root: this.requireEl('#visor-app') },
          } as XRSessionInit);

          this.renderer.setClearColor(0x000000, 0);
          this.shaderBundle.uniforms.uArOpacity.value = 0.92;
          this.shaderBundle.uniforms.uPortalRadius.value = 0.42;
          this.arStatusEl.textContent = '🌐 WebXR AR 6DOF activo · Camina hacia el portal';
          this.renderLoop.setXRPresenting(true);

          session.addEventListener('end', () => {
            this.renderLoop.setXRPresenting(false);
            this.exitArMode();
          });

          await this.renderer.xr.setSession(session);
          return;
        }
      } catch {
        // Continúa limpiamente hacia el Modo Portal AR Universal (cámara + sensores)
      }
    }

    // 2. Modo Portal AR Universal (iPhone iOS + Android + Laptop con cámara)
    this.renderer.setClearColor(0x000000, 0);
    const camResult = await this.cameraAr.start();
    const gyroOk = await this.gyroController.enable();
    if (gyroOk) this.gyroBtn.classList.add('is-active');
    await this.stepWalk.enable();

    if (!camResult.ok && camResult.message) {
      this.arNoteEl.textContent = camResult.message;
      this.arNoteEl.hidden = false;
    }

    this.arOpacitySlider.value = '94';
    this.shaderBundle.uniforms.uArOpacity.value = 0.94;
    this.animatePortalRadius(0.36);
    this.arStatusEl.textContent = '🚪 Portal 1820 abierto · Da 3 pasos para cruzar (0/3)';
  }

  private exitArMode(): void {
    if (!this.arModeActive) return;
    this.arModeActive = false;
    this.arPortalImmersed = false;
    this.arPortalSteps = 0;

    if (this.renderer.xr.isPresenting) {
      void this.renderer.xr.getSession()?.end();
    }

    this.cameraAr.stop();
    this.stepWalk.disable();
    this.stepWalk.resetSteps();
    this.gyroController.disable();
    this.gyroBtn.classList.remove('is-active');
    this.arBtn.classList.remove('is-active');
    this.arHud.hidden = true;
    this.arNoteEl.hidden = true;

    this.renderer.setClearColor(0x0e0e10, 1);
    this.shaderBundle.uniforms.uArOpacity.value = 1.0;
    this.shaderBundle.uniforms.uPortalRadius.value = 2.0;
    this.renderLoop.markDirty('glsl-transition');
  }

  private toggleArPortalImmersion(): void {
    if (!this.arModeActive) return;
    this.arPortalImmersed = !this.arPortalImmersed;
    if (this.arPortalImmersed) {
      this.arPortalSteps = 3;
      this.animatePortalRadius(1.75);
      this.arStatusEl.textContent = `✦ Dentro de ${this.activeSpace.name} · Gira 360° o camina a la siguiente sala`;
    } else {
      this.arPortalSteps = 0;
      this.animatePortalRadius(0.36);
      this.arStatusEl.textContent = '🚪 Portal 1820 abierto · Da 3 pasos para cruzar (0/3)';
    }
  }

  /**
   * Cada paso real (acelerómetro o botón táctil):
   * - Antes de cruzar: expande el portal dorado (0.36 -> 0.56 -> 0.85 -> inmersión total).
   * - Ya inmerso: produce un impulso suave hacia adelante y al 3.er paso cruza
   *   automáticamente a la siguiente sala adyacente del recorrido.
   */
  private handleWalkStep(): void {
    if (!this.arModeActive) return;

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(14);
      } catch {
        // Ignora si el navegador restringe vibración
      }
    }

    // Pequeño pulso de zoom de cámara simulando zancada natural
    const baseFov = this.camera.fov;
    this.renderLoop.startTransition('step-pulse', 240, (t) => {
      const pulse = Math.sin(t * Math.PI);
      this.camera.fov = MathUtils.clamp(baseFov - pulse * 2.2, 34, 82);
      this.camera.updateProjectionMatrix();
    });

    this.arPortalSteps += 1;

    if (!this.arPortalImmersed) {
      if (this.arPortalSteps === 1) {
        this.animatePortalRadius(0.54);
        this.arStatusEl.textContent = '🚪 Acercándote al portal... (1/3 pasos)';
      } else if (this.arPortalSteps === 2) {
        this.animatePortalRadius(0.84);
        this.arStatusEl.textContent = '🚪 ¡Un paso más para entrar a San Lorenzo! (2/3)';
      } else {
        this.arPortalImmersed = true;
        this.arPortalSteps = 0;
        this.animatePortalRadius(1.75);
        this.arStatusEl.textContent = `✦ ¡Entraste a ${this.activeSpace.name}! Gira 360° o camina para avanzar`;
      }
      return;
    }

    // Ya inmerso: cada 3 pasos avanza automáticamente al siguiente ambiente conectado
    if (this.arPortalSteps >= 3) {
      this.arPortalSteps = 0;
      const nextPortal = this.activeSpace.portals[0];
      if (nextPortal) {
        this.arStatusEl.textContent = `👣 Avanzando hacia ${nextPortal.label}...`;
        void this.navigateToSpace(nextPortal.targetSpaceId).then(() => {
          if (this.arModeActive) {
            this.arStatusEl.textContent = `✦ Ahora en ${this.activeSpace.name} · Gira 360° o sigue caminando`;
          }
        });
      }
    } else {
      this.arStatusEl.textContent = `👣 Caminando en ${this.activeSpace.name} (${this.arPortalSteps}/3 pasos para avanzar)`;
    }
  }

  private animatePortalRadius(targetRadius: number): void {
    const startRadius = this.shaderBundle.uniforms.uPortalRadius.value;
    this.renderLoop.startTransition('ar-portal-radius', 280, (t) => {
      const eased = 1 - Math.pow(1 - t, 3);
      this.shaderBundle.uniforms.uPortalRadius.value =
        startRadius + (targetRadius - startRadius) * eased;
    });
  }

  private async toggleWebXR(): Promise<void> {
    if (this.renderer.xr.isPresenting) {
      await this.renderer.xr.getSession()?.end();
      return;
    }

    const xr = navigator.xr;
    if (!xr) {
      this.bottomDrawer.askAbout('Explícame cómo funciona el modo inmersivo 360° en este dispositivo.');
      return;
    }

    try {
      const supported = await xr.isSessionSupported('immersive-vr');
      if (!supported) {
        this.bottomDrawer.askAbout('¿Qué puedo explorar aquí en 360° sin visor VR?');
        return;
      }

      const session = await xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor'],
      });

      this.hotspotLayer.setImmersive(true);
      this.bottomDrawer.setHiddenForVR(true);
      this.renderLoop.setXRPresenting(true);

      session.addEventListener('end', () => {
        this.hotspotLayer.setImmersive(false);
        this.bottomDrawer.setHiddenForVR(false);
        this.renderLoop.setXRPresenting(false);
      });

      await this.renderer.xr.setSession(session);
    } catch {
      this.hotspotLayer.setImmersive(false);
      this.bottomDrawer.setHiddenForVR(false);
      this.renderLoop.setXRPresenting(false);
    }
  }

  private openSpacesModal(): void {
    this.passportModal.open(this.activeSpace.id, this.visitedSpaces);
  }

  private openHotspotModal(hotspot: Hotspot): void {
    this.selectedModalHotspot = hotspot;
    trackAnalyticsEvent({
      type: 'hotspot_open',
      spaceId: this.activeSpace.id,
      label: hotspot.title,
    });
    this.hotspotModalTitle.textContent = hotspot.title;

    if (hotspot.imageUrl) {
      this.hotspotModalImg.src = hotspot.imageUrl;
      this.hotspotModalImg.alt = hotspot.title;
      this.hotspotModalImg.style.objectPosition = hotspot.imagePosition ?? '50% 50%';
      this.hotspotModalImg.hidden = false;
    } else {
      this.hotspotModalImg.hidden = true;
    }

    this.hotspotModalMeta.innerHTML = `
      <span class="badge-status">${hotspot.status === 'validated' ? '✓ Archivo Validado' : '◌ En validación'}</span>
      <span class="badge-status">${hotspot.periods.includes('1820') ? '1820' : 'Presente'}</span>
    `;
    this.hotspotModalDesc.textContent = hotspot.description;

    if (hotspot.historicalNote1820) {
      this.hotspotModalNote.textContent = `Nota 1820: ${hotspot.historicalNote1820}`;
      this.hotspotModalNote.hidden = false;
    } else {
      this.hotspotModalNote.hidden = true;
    }

    this.hotspotModalSources.textContent = `Fuente: ${hotspot.sources
      .map((s) => `${s.title} (${s.archive})`)
      .join(' · ')}`;

    this.hotspotModal.hidden = false;
  }

  /**
   * Enfoca suavemente la cámara hacia un hotspot destacado dentro de los límites de la panorámica.
   */
  private focusCameraOnHotspot(hotspot: Hotspot, durationMs: number): void {
    const targetYaw = Math.atan2(-hotspot.position.x, -hotspot.position.z);
    const horizDist = Math.hypot(hotspot.position.x, hotspot.position.z);
    const targetPitch = Math.atan2(hotspot.position.y, Math.max(0.001, horizDist));

    const startYaw = this.yawRad;
    const startPitch = this.pitchRad;
    const deltaYaw = Math.atan2(Math.sin(targetYaw - startYaw), Math.cos(targetYaw - startYaw));

    this.renderLoop.startTransition('focus-hotspot', durationMs, (t) => {
      const smooth = t * t * (3 - 2 * t);
      this.yawRad = startYaw + deltaYaw * smooth;
      this.pitchRad = startPitch + (targetPitch - startPitch) * smooth;
    });
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Algunos navegadores móviles iOS no exponen requestFullscreen
    }
  }

  /**
   * Paneo cinematográfico suave dentro de los límites de la panorámica activa
   * (usado por el Tour Guiado Automático; termina limpiamente en 0 FPS).
   */
  private startCinematicPan(durationMs: number): void {
    const { projection } = this.activeSpace;
    const hfovRad = MathUtils.degToRad(projection.hfovDeg);
    const vfovRad = MathUtils.degToRad(this.camera.fov);
    const camHfovRad = 2 * Math.atan(Math.tan(vfovRad * 0.5) * this.camera.aspect);
    const maxYaw = Math.max(0.08, (hfovRad - camHfovRad) * 0.42);

    const startYaw = this.yawRad;
    const targetYaw = startYaw >= 0 ? -maxYaw : maxYaw;

    this.renderLoop.startTransition('auto-tour-pan', durationMs, (t) => {
      const smooth = t * t * (3 - 2 * t);
      this.yawRad = startYaw + (targetYaw - startYaw) * smooth;
    });
  }

  private setupPwa(): void {
    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault();
      this.deferredInstallPrompt = ev as unknown as { prompt: () => Promise<void> };
      this.demoShowcaseModal.setPwaInstallAvailable(true);
    });

    if ('serviceWorker' in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }

  private requireEl<T extends HTMLElement = HTMLElement>(selector: string): T {
    const el = document.querySelector<T>(selector);
    if (!el) throw new Error(`Elemento DOM requerido no encontrado: ${selector}`);
    return el;
  }
}

// ErrorBoundary raíz: evita pantallas en blanco ante fallos de WebGL o inicialización
try {
  new VisorDeBolsilloApp();
} catch (err) {
  const host = document.getElementById('visor-app');
  if (host) {
    const message = err instanceof Error ? err.message : 'Error inicializando WebGL.';
    host.innerHTML = `
      <div style="display:grid;place-items:center;height:100dvh;padding:24px;text-align:center;color:#f7f3ec;background:#0e0e10;">
        <div style="max-width:340px;padding:20px;border-radius:18px;border:1px solid rgba(200,155,84,0.4);background:rgba(255,255,255,0.04);">
          <h1 style="font-size:16px;margin-bottom:8px;">Visor de Bolsillo</h1>
          <p style="font-size:13px;color:rgba(247,243,236,0.75);">${message}</p>
        </div>
      </div>
    `;
  }
}
