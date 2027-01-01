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
import { MiniRadarMap } from './components/MiniRadarMap.js';
import { PassportModal } from './components/PassportModal.js';
import { PresentationHud } from './components/PresentationHud.js';
import { TimeSlider } from './components/TimeSlider.js';
import { trackAnalyticsEvent } from './core/analyticsClient.js';
import { AmbientSoundEngine } from './core/AmbientSoundEngine.js';
import {
  AutoTourController,
  type PresentationSnapshot,
} from './core/AutoTourController.js';
import { CameraArController } from './core/CameraArController.js';
import { GyroController } from './core/GyroController.js';
import { LivingAtmosphereLayer } from './core/LivingAtmosphereLayer.js';
import {
  createPanoramaGeometry,
  createPanoramaShaderMaterial,
} from './core/PanoramaShader.js';
import { RenderLoop } from './core/RenderLoop.js';
import { StepWalkDetector } from './core/StepWalkDetector.js';
import { TextureCache } from './core/TextureCache.js';
import { WalkLocomotionController } from './core/WalkLocomotionController.js';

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
  private readonly livingAtmosphere: LivingAtmosphereLayer;
  private readonly renderLoop: RenderLoop;
  private readonly textureCache: TextureCache;
  private readonly shaderBundle = createPanoramaShaderMaterial();
  private readonly hotspotLayer: HotspotLayer;
  private readonly timeSlider: TimeSlider;
  private readonly bottomDrawer: BottomDrawer;
  private readonly passportModal: PassportModal;
  private readonly demoShowcaseModal: DemoShowcaseModal;
  private readonly introCover: IntroCover;
  private readonly miniRadar: MiniRadarMap;
  private readonly gyroController: GyroController;
  private readonly cameraAr: CameraArController;
  private readonly stepWalk: StepWalkDetector;
  private readonly walkLocomotion: WalkLocomotionController;
  private readonly walkSound = new AmbientSoundEngine();
  private readonly autoTour: AutoTourController;
  private readonly presentationHud: PresentationHud;
  private readonly cinematicPlayer: Cinematic1817Player;
  private deferredInstallPrompt: { prompt: () => Promise<void> } | null = null;
  private walkModeActive = false;
  private livingSceneEnabled = true;
  private walkTransitionPending = false;
  private walkHoldStartMs = 0;
  private walkBackStartMs = 0;
  private arModeActive = false;
  private arPortalImmersed = false;
  private arPortalSteps = 0;
  private baseFittedFov = 68;
  private walkDepthLevel = 0;
  private walkForwardDist = 0;
  private walkBobY = 0;
  private walkRollRad = 0;
  private arSensorCheckTimer: ReturnType<typeof setTimeout> | null = null;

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
  private readonly walkBtn: HTMLButtonElement;
  private readonly moreMenuBtn: HTMLButtonElement;
  private readonly moreMenu: HTMLElement;
  private readonly livingBtn: HTMLButtonElement;
  private readonly livingBtnLabel: HTMLElement;
  private readonly walkHud: HTMLElement;
  private readonly walkRoomFrom: HTMLElement;
  private readonly walkRoomNext: HTMLElement;
  private readonly walkBadgeGyro: HTMLElement;
  private readonly walkBadgeStep: HTMLElement;
  private readonly walkProgressFill: HTMLElement;
  private readonly walkHoldBtn: HTMLButtonElement;
  private readonly walkBackBtn: HTMLButtonElement;
  private readonly walkSoundBtn: HTMLButtonElement;
  private readonly arBtn: HTMLButtonElement;
  private readonly arHud: HTMLElement;
  private readonly arStatusEl: HTMLElement;
  private readonly arNoteEl: HTMLElement;
  private readonly arOpacitySlider: HTMLInputElement;
  private readonly arBadgeCam: HTMLElement;
  private readonly arBadgeGyro: HTMLElement;
  private readonly arBadgeStep: HTMLElement;
  private readonly arMotionFill: HTMLElement;
  private readonly arStepDots: HTMLElement[];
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
    this.walkBtn = this.requireEl<HTMLButtonElement>('#walk-btn');
    this.moreMenuBtn = this.requireEl<HTMLButtonElement>('#more-menu-btn');
    this.moreMenu = this.requireEl('#more-menu');
    this.livingBtn = this.requireEl<HTMLButtonElement>('#living-btn');
    this.livingBtnLabel = this.requireEl('#living-btn-label');
    this.walkHud = this.requireEl('#walk-hud');
    this.walkRoomFrom = this.requireEl('#walk-room-from');
    this.walkRoomNext = this.requireEl('#walk-room-next');
    this.walkBadgeGyro = this.requireEl('#walk-badge-gyro');
    this.walkBadgeStep = this.requireEl('#walk-badge-step');
    this.walkProgressFill = this.requireEl('#walk-progress-fill');
    this.walkHoldBtn = this.requireEl<HTMLButtonElement>('#walk-hold-btn');
    this.walkBackBtn = this.requireEl<HTMLButtonElement>('#walk-back-btn');
    this.walkSoundBtn = this.requireEl<HTMLButtonElement>('#walk-sound-btn');
    this.arBtn = this.requireEl<HTMLButtonElement>('#ar-btn');
    this.arHud = this.requireEl('#ar-hud');
    this.arStatusEl = this.requireEl('#ar-status');
    this.arNoteEl = this.requireEl('#ar-note');
    this.arOpacitySlider = this.requireEl<HTMLInputElement>('#ar-opacity-slider');
    this.arBadgeCam = this.requireEl('#ar-badge-cam');
    this.arBadgeGyro = this.requireEl('#ar-badge-gyro');
    this.arBadgeStep = this.requireEl('#ar-badge-step');
    this.arMotionFill = this.requireEl('#ar-motion-fill');
    this.arStepDots = Array.from(this.requireEl('#ar-step-dots').querySelectorAll('.ar-step-dot'));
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
    this.livingAtmosphere = new LivingAtmosphereLayer(this.scene, window.devicePixelRatio || 1);

    this.textureCache = new TextureCache({
      maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(),
    });

    // 3. Capa híbrida de hotspots (DOM + Raycaster + Sprites 3D en WebXR)
    this.hotspotLayer = new HotspotLayer(hotspotContainer, this.scene, {
      onSelectHotspot: (hotspot) => this.openHotspotModal(hotspot),
      onSelectPortal: (portal) => void this.walkThroughPortal(portal),
      onGazeChange: (hotspot) => this.handleGazeFocusChange(hotspot),
    });

    // 4. Motor On-Demand (0 FPS en reposo + modo Escena Viva eco 24 fps con auto-reposo)
    this.renderLoop = new RenderLoop({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      onBeforeRender: (nowMs) => {
        const elapsedSec = nowMs * 0.001;
        const outdoor = this.isOutdoorSpace(this.activeSpace.id);
        this.shaderBundle.uniforms.uTime.value = elapsedSec;
        this.shaderBundle.uniforms.uOutdoorWeight.value = outdoor ? 1.0 : 0.0;
        this.livingAtmosphere.update(elapsedSec, outdoor, this.shaderBundle.uniforms.uEraMix.value);
        this.applyCameraOrientation();
        this.hotspotLayer.updateProjection(this.camera, window.innerWidth, window.innerHeight);
      },
      onTelemetry: ({ fps, isIdle, isLiving }) => {
        this.fpsPill.classList.toggle('is-active', !isIdle);
        this.fpsText.textContent = isIdle
          ? '0 FPS · Reposo'
          : isLiving
            ? `${fps} FPS · Viva`
            : `${fps} FPS`;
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

    this.miniRadar = new MiniRadarMap(appRoot, this.tour.spaces, {
      onOpenFullMap: () => this.openSpacesModal(),
    });
    this.miniRadar.setSpace(this.activeSpace.id, this.visitedSpaces);
    this.miniRadar.setVisible(false);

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
        this.miniRadar.setVisible(true);
        if (this.livingSceneEnabled) {
          this.renderLoop.setLivingMode(true, { targetFps: 24, autoSleepMs: 14000 });
        }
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

    // 7. Controlador de giroscopio 3D + Caminata Continua + Cámara AR opcional
    this.gyroController = new GyroController({
      onDelta: ({ deltaYawRad, deltaPitchRad }) => {
        this.yawRad += deltaYawRad;
        this.pitchRad += deltaPitchRad;
        if (this.walkModeActive) {
          this.updateWalkRouteLabels();
        }
        this.renderLoop.markDirty('pointer');
      },
      onSensorActive: () => {
        this.setSensorBadge(this.arBadgeGyro, '🧭 Giro OK', 'ok');
        this.setSensorBadge(this.walkBadgeGyro, '🧭 Giro OK', 'ok');
      },
    });
    if (!GyroController.isSupported()) {
      this.gyroBtn.hidden = true;
    }

    this.cameraAr = new CameraArController(this.requireEl<HTMLVideoElement>('#visor-ar-video'));
    this.walkLocomotion = new WalkLocomotionController({
      onFootstepImpact: () => {
        this.walkSound.playFootstep(AmbientSoundEngine.surfaceForSpace(this.activeSpace.id));
        this.vibrateStep(10);
      },
      onThresholdReached: (direction) => {
        if (!this.walkModeActive || this.walkTransitionPending) return;
        this.walkTransitionPending = true;
        const targetId =
          direction === 'forward' ? this.resolveNextWalkSpaceId() : this.resolvePrevWalkSpaceId();
        void this.navigateToSpace(targetId, { walkDolly: true }).finally(() => {
          this.walkLocomotion.resetForNewSpace();
          this.walkTransitionPending = false;
          if (this.walkModeActive) {
            this.walkSound.setMode(AmbientSoundEngine.ambientForSpace(this.activeSpace.id));
            this.updateWalkRouteLabels();
            this.walkProgressFill.style.transform = 'scaleX(0.03)';
            if (this.walkLocomotion.getSnapshot().isMoving) {
              this.ensureWalkLoopRunning();
            }
          }
        });
      },
    });
    this.stepWalk = new StepWalkDetector({
      onStep: () => {
        if (this.walkModeActive) {
          this.walkLocomotion.addStepImpulse(1);
          this.ensureWalkLoopRunning();
        } else if (this.arModeActive) {
          this.handleWalkStep();
        }
      },
      onMotionLevel: (level) => {
        const clamped = Math.max(0.06, Math.min(1, level));
        this.arMotionFill.style.transform = `scaleX(${clamped.toFixed(2)})`;
      },
      onSensorActive: () => {
        this.setSensorBadge(this.arBadgeStep, '👣 Pasos OK', 'ok');
        this.setSensorBadge(this.walkBadgeStep, '👣 Pasos OK', 'ok');
      },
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

    const [texPresent, tex1820, depthTex] = await Promise.all([
      this.textureCache.getPanorama(space, 'present', {
        onUpgradeReady: (hd) => applyHdUpgrade('present', hd),
      }),
      this.textureCache.getPanorama(space, '1820', {
        onUpgradeReady: (hd) => applyHdUpgrade('1820', hd),
      }),
      this.textureCache.getDepthMap(space),
    ]);

    this.shaderBundle.uniforms.uTexPresent.value = texPresent;
    this.shaderBundle.uniforms.uTex1820.value = tex1820;
    this.shaderBundle.uniforms.uDepthMap.value = depthTex ?? this.shaderBundle.flatDepthTexture;
    this.syncTexelSize(texPresent);
    this.shaderBundle.uniforms.uEraMix.value = this.activePeriod === '1820' ? 1.0 : 0.0;

    this.hotspotLayer.setSpaceData(space.hotspots, space.portals, this.activePeriod);
    this.renderLoop.markDirty('init');
    this.triggerPredictivePreload(space);
  }

  /**
   * Transición cinematográfica GLSL hacia otra sala usando texturas precargadas
   * con createImageBitmap(). Con `walkDolly: true` aplica empuje óptico radial (420 ms).
   */
  public async navigateToSpace(
    targetSpaceId: string,
    options: { walkDolly?: boolean } = {}
  ): Promise<void> {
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

      const [nextPresent, next1820, nextDepth] = await Promise.all([
        this.textureCache.getPanorama(nextSpace, 'present', {
          signal: controller.signal,
          onUpgradeReady: (hd) => applyNextHdUpgrade('present', hd),
        }),
        this.textureCache.getPanorama(nextSpace, '1820', {
          signal: controller.signal,
          onUpgradeReady: (hd) => applyNextHdUpgrade('1820', hd),
        }),
        this.textureCache.getDepthMap(nextSpace, controller.signal),
      ]);

      if (controller.signal.aborted) return;
      latestPresent = latestPresent ?? nextPresent;
      latest1820 = latest1820 ?? next1820;
      const resolvedNextDepth = nextDepth ?? this.shaderBundle.flatDepthTexture;

      this.shaderBundle.uniforms.uTexNextPresent.value = latestPresent;
      this.shaderBundle.uniforms.uTexNext1820.value = latest1820;
      this.shaderBundle.uniforms.uNextDepthMap.value = resolvedNextDepth;

      // Transición GLSL: 420 ms con empuje óptico radial al cruzar caminando, o 260 ms estándar
      const useWalkDolly = options.walkDolly === true;
      const durationMs = useWalkDolly ? 420 : 260;

      await new Promise<void>((resolveTransition) => {
        this.renderLoop.startTransition(
          'room-crossfade',
          durationMs,
          (progress, elapsedSec) => {
            this.shaderBundle.uniforms.uRoomTransition.value = progress;
            this.shaderBundle.uniforms.uMotionBlur.value = useWalkDolly
              ? Math.sin(progress * Math.PI)
              : 0;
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
            this.shaderBundle.uniforms.uDepthMap.value = resolvedNextDepth;
            this.syncTexelSize(finalPresent);
            this.shaderBundle.uniforms.uRoomTransition.value = 0.0;
            this.shaderBundle.uniforms.uMotionBlur.value = 0.0;

            this.activeSpace = nextSpace;
            this.visitedSpaces.add(nextSpace.id);
            trackAnalyticsEvent({ type: 'space_visit', spaceId: nextSpace.id });
            this.textureCache.setPinnedKeys([
              TextureCache.resolveTextureKey(nextSpace, 'present'),
              TextureCache.resolveTextureKey(nextSpace, '1820'),
            ]);

            this.applyInitialCamera(nextSpace);
            this.miniRadar.setSpace(nextSpace.id, this.visitedSpaces);
            this.hotspotLayer.setSpaceData(nextSpace.hotspots, nextSpace.portals, this.activePeriod);
            this.bottomDrawer.setSpace(nextSpace, this.activePeriod);
            this.updateTopModeLabel();
            this.renderLoop.markDirty('texture-ready');
            this.triggerPredictivePreload(nextSpace);
            resolveTransition();
          }
        );
      });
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
    this.walkDepthLevel = 0;
    this.walkForwardDist = 0;
    this.walkBobY = 0;
    this.walkRollRad = 0;
    this.camera.position.set(0, 0, 0);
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
      this.baseFittedFov = initialCamera.fovDeg;
      this.camera.fov = MathUtils.clamp(this.baseFittedFov - this.walkDepthLevel * 5.5, 30, 82);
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
    this.baseFittedFov = MathUtils.clamp(fittedFov, 36, 82);
    this.camera.fov = MathUtils.clamp(this.baseFittedFov - this.walkDepthLevel * 5.5, 30, 82);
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

    // Paralaje 2.5D en tiempo real: acopla mapa de profundidad al giro, inclinación y zancada
    const initYaw = MathUtils.degToRad(this.activeSpace.initialCamera.yawDeg);
    const relYaw = Math.atan2(Math.sin(this.yawRad - initYaw), Math.cos(this.yawRad - initYaw));
    const walkZ = MathUtils.clamp(this.walkForwardDist / 4.4, 0, 1);
    const swayX = this.walkRollRad * 32;
    const bobParallaxY = this.walkBobY * 1.8;
    const parallaxX = MathUtils.clamp(Math.sin(relYaw) * 0.72 + swayX, -1, 1);
    const parallaxY = MathUtils.clamp(this.pitchRad * 1.15 + bobParallaxY, -0.8, 0.8);
    this.shaderBundle.uniforms.uParallaxOffset.value.set(parallaxX, parallaxY, walkZ);

    // Posición física al caminar hacia adelante (genera paralaje 3D real frente a hotspots y muros)
    this.camera.position.set(
      -Math.sin(this.yawRad) * this.walkForwardDist,
      this.walkBobY,
      -Math.cos(this.yawRad) * this.walkForwardDist
    );
    this.camera.rotation.y = this.yawRad;
    this.camera.rotation.x = this.pitchRad;
    this.camera.rotation.z = this.walkRollRad;
    this.camera.updateMatrixWorld();
    this.miniRadar?.updateOrientation(this.yawRad);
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
      this.miniRadar.setVisible(true);
      return;
    }

    this.miniRadar.setVisible(false);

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
    this.miniDock.hidden = !hidden || this.walkModeActive || this.arModeActive;
    this.bottomDrawer.setOpen(!hidden);
    this.hudToggleBtn.classList.toggle('is-active', hidden);
    this.hudToggleLabel.textContent = hidden ? 'Mostrar paneles' : 'Ocultar paneles';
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

      if (this.walkModeActive) {
        if (key === 'ArrowUp' || key.toLowerCase() === 'w') {
          ev.preventDefault();
          this.walkLocomotion.setHoldDirection(1);
          this.walkHoldBtn.classList.add('is-walking');
          this.ensureWalkLoopRunning();
          return;
        }
        if (key === 'ArrowDown' || key.toLowerCase() === 's') {
          ev.preventDefault();
          this.walkLocomotion.setHoldDirection(-1);
          this.ensureWalkLoopRunning();
          return;
        }
        if (key === 'Escape') {
          ev.preventDefault();
          this.exitWalkMode();
          return;
        }
      }

      if (this.arModeActive) {
        if (key === 'ArrowUp' || key.toLowerCase() === 'w') {
          ev.preventDefault();
          this.stepWalk.triggerManualStep();
          return;
        }
        if (key === 'ArrowDown' || key.toLowerCase() === 's') {
          ev.preventDefault();
          this.handleWalkBackStep();
          return;
        }
        if (key === 'Escape') {
          ev.preventDefault();
          this.exitArMode();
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

    window.addEventListener('keyup', (ev) => {
      if (!this.walkModeActive) return;
      const k = ev.key.toLowerCase();
      if (ev.key === 'ArrowUp' || k === 'w' || ev.key === 'ArrowDown' || k === 's') {
        this.walkLocomotion.setHoldDirection(0);
        this.walkHoldBtn.classList.remove('is-walking');
      }
    });

    // Menú desplegable compacto ⋯ en cabecera móvil
    const closeMoreMenu = (): void => {
      this.moreMenu.hidden = true;
      this.moreMenuBtn.setAttribute('aria-expanded', 'false');
    };
    this.livingBtn.addEventListener('click', () => this.toggleLivingScene());
    this.moreMenuBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = this.moreMenu.hidden;
      this.moreMenu.hidden = !willOpen;
      this.moreMenuBtn.setAttribute('aria-expanded', String(willOpen));
    });
    this.moreMenu.addEventListener('click', () => closeMoreMenu());
    document.addEventListener('click', (ev) => {
      if (!this.moreMenu.hidden && !this.moreMenu.contains(ev.target as Node) && ev.target !== this.moreMenuBtn) {
        closeMoreMenu();
      }
    });

    // Modo Caminar Inmersivo (sin cámara trasera)
    this.walkBtn.addEventListener('click', () => void this.toggleWalkMode());
    this.requireEl('#walk-exit-btn').addEventListener('click', () => this.exitWalkMode());
    this.walkSoundBtn.addEventListener('click', () => {
      const nextMuted = !this.walkSound.isMuted();
      this.walkSound.setMuted(nextMuted);
      this.walkSoundBtn.textContent = nextMuted ? '🔇' : '🔊';
      this.walkSoundBtn.classList.toggle('is-active', !nextMuted);
    });
    this.walkHud.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    // Botón ergonómico "Mantén para caminar" (sostener = caminata continua; toque corto = 1 zancada)
    const startHoldForward = (ev: PointerEvent): void => {
      ev.preventDefault();
      this.walkHoldStartMs = performance.now();
      this.walkHoldBtn.classList.add('is-walking');
      this.walkHoldBtn.setPointerCapture(ev.pointerId);
      this.walkLocomotion.setHoldDirection(1);
      this.ensureWalkLoopRunning();
    };
    const stopHoldForward = (ev: PointerEvent): void => {
      this.walkHoldBtn.classList.remove('is-walking');
      if (this.walkHoldBtn.hasPointerCapture(ev.pointerId)) {
        this.walkHoldBtn.releasePointerCapture(ev.pointerId);
      }
      this.walkLocomotion.setHoldDirection(0);
      if (performance.now() - this.walkHoldStartMs < 210) {
        this.walkLocomotion.addStepImpulse(1);
        this.ensureWalkLoopRunning();
      }
    };
    this.walkHoldBtn.addEventListener('pointerdown', startHoldForward);
    this.walkHoldBtn.addEventListener('pointerup', stopHoldForward);
    this.walkHoldBtn.addEventListener('pointercancel', stopHoldForward);

    const startHoldBack = (ev: PointerEvent): void => {
      ev.preventDefault();
      this.walkBackStartMs = performance.now();
      this.walkBackBtn.setPointerCapture(ev.pointerId);
      this.walkLocomotion.setHoldDirection(-1);
      this.ensureWalkLoopRunning();
    };
    const stopHoldBack = (ev: PointerEvent): void => {
      if (this.walkBackBtn.hasPointerCapture(ev.pointerId)) {
        this.walkBackBtn.releasePointerCapture(ev.pointerId);
      }
      this.walkLocomotion.setHoldDirection(0);
      if (performance.now() - this.walkBackStartMs < 210) {
        this.walkLocomotion.addStepImpulse(-1);
        this.ensureWalkLoopRunning();
      }
    };
    this.walkBackBtn.addEventListener('pointerdown', startHoldBack);
    this.walkBackBtn.addEventListener('pointerup', stopHoldBack);
    this.walkBackBtn.addEventListener('pointercancel', stopHoldBack);

    this.presentBtn.addEventListener('click', () => {
      if (this.walkModeActive) this.exitWalkMode();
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
    this.requireEl('#ar-back-btn').addEventListener('click', () => this.handleWalkBackStep());
    this.requireEl('#ar-portal-toggle').addEventListener('click', () => this.toggleArPortalImmersion());
    this.requireEl('#ar-switch-cam').addEventListener('click', () => void this.switchArCamera());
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

  /**
   * Caminata guiada al tocar un disco de piso (estilo Street View):
   * orienta la mirada hacia la puerta, da una zancada con sonido de pisada y cruza con dolly blur.
   */
  private async walkThroughPortal(portal: import('@visor/shared').PortalLink): Promise<void> {
    const targetYaw = Math.atan2(-portal.position.x, -portal.position.z);
    const startYaw = this.yawRad;
    const deltaYaw = Math.atan2(Math.sin(targetYaw - startYaw), Math.cos(targetYaw - startYaw));
    const startDist = this.walkForwardDist;
    const startFov = this.camera.fov;

    this.walkSound.playFootstep(AmbientSoundEngine.surfaceForSpace(this.activeSpace.id));
    this.vibrateStep(12);

    await new Promise<void>((resolveGlide) => {
      this.renderLoop.startTransition(
        'portal-walk-approach',
        260,
        (t) => {
          const eased = 1 - Math.pow(1 - t, 3);
          this.yawRad = startYaw + deltaYaw * eased;
          this.walkForwardDist = startDist + (3.2 - startDist) * eased;
          this.walkBobY = Math.sin(t * Math.PI) * -0.18;
          this.camera.fov = MathUtils.clamp(startFov - 6 * eased, 30, 82);
          this.camera.updateProjectionMatrix();
        },
        resolveGlide
      );
    });

    await this.navigateToSpace(portal.targetSpaceId, { walkDolly: true });
    if (this.walkModeActive) {
      this.walkLocomotion.resetForNewSpace();
      this.walkSound.setMode(AmbientSoundEngine.ambientForSpace(this.activeSpace.id));
      this.updateWalkRouteLabels();
      this.walkProgressFill.style.transform = 'scaleX(0.03)';
    }
  }

  /**
   * Modo Caminar Inmersivo (Fase 1):
   * Pantalla 100% dentro de la Casa del Moto Méndez SIN cámara trasera.
   * Combina giroscopio 3D por cuaterniones, pasos físicos reales, botón táctil continuo
   * y pisadas procedurales diferenciadas por superficie (piedra / madera).
   */
  private async toggleWalkMode(): Promise<void> {
    if (this.walkModeActive) {
      this.exitWalkMode();
      return;
    }

    if (this.arModeActive) this.exitArMode();
    if (this.autoTour.isActive()) this.autoTour.stop();

    this.walkModeActive = true;
    this.walkTransitionPending = false;
    this.walkLocomotion.resetForNewSpace();
    this.walkBtn.classList.add('is-active');
    this.walkHud.hidden = false;
    this.walkProgressFill.style.transform = 'scaleX(0.03)';
    this.setPanelsHidden(true);
    this.updateWalkRouteLabels();
    this.setSensorBadge(this.walkBadgeGyro, '🧭 Giro...', 'neutral');
    this.setSensorBadge(this.walkBadgeStep, '👣 Pasos...', 'neutral');

    // Arranca paisaje sonoro sutil (desbloqueado por el clic del usuario)
    this.walkSound.start(AmbientSoundEngine.ambientForSpace(this.activeSpace.id));
    this.walkSoundBtn.textContent = this.walkSound.isMuted() ? '🔇' : '🔊';
    this.walkSoundBtn.classList.toggle('is-active', !this.walkSound.isMuted());

    // Permisos de giroscopio y acelerómetro EN PARALELO dentro del mismo toque (iOS Safari)
    const [gyroOk, stepOk] = await Promise.all([
      this.gyroController.enable(),
      this.stepWalk.enable(),
    ]);
    if (!this.walkModeActive) return;

    if (gyroOk) {
      this.gyroBtn.classList.add('is-active');
      this.setSensorBadge(this.walkBadgeGyro, '🧭 Giro listo', 'ok');
    } else {
      this.setSensorBadge(this.walkBadgeGyro, '🧭 Táctil', 'warn');
    }

    if (stepOk) {
      this.setSensorBadge(this.walkBadgeStep, '👣 Camina', 'ok');
    } else {
      this.setSensorBadge(this.walkBadgeStep, '👣 Botón / ↑↓', 'warn');
    }

    this.renderLoop.markDirty('init');
    if (this.livingSceneEnabled) {
      this.renderLoop.setLivingMode(true, { targetFps: 24, autoSleepMs: 14000 });
    }
  }

  private toggleLivingScene(): void {
    this.livingSceneEnabled = !this.livingSceneEnabled;
    this.shaderBundle.uniforms.uLivingStrength.value = this.livingSceneEnabled ? 1.0 : 0.0;
    this.livingAtmosphere.setVisible(this.livingSceneEnabled);
    this.livingBtn.classList.toggle('is-active', this.livingSceneEnabled);
    this.livingBtnLabel.textContent = this.livingSceneEnabled
      ? 'Escena Viva: ON'
      : 'Escena Viva: OFF';
    this.renderLoop.setLivingMode(this.livingSceneEnabled, {
      targetFps: 24,
      autoSleepMs: 14000,
    });
    this.renderLoop.markDirty('glsl-transition');
  }

  private isOutdoorSpace(spaceId: string): boolean {
    return spaceId !== 'galeria-reliquias' && spaceId !== 'dormitorio-historico';
  }

  private exitWalkMode(): void {
    if (!this.walkModeActive) return;
    this.walkModeActive = false;
    this.walkTransitionPending = false;
    this.walkLocomotion.stop();
    this.walkSound.stop();
    this.stepWalk.disable();
    this.stepWalk.resetSteps();
    this.gyroController.disable();
    this.gyroBtn.classList.remove('is-active');
    this.walkBtn.classList.remove('is-active');
    this.walkHoldBtn.classList.remove('is-walking');
    this.walkHud.hidden = true;
    this.miniDock.hidden = !this.panelsHidden;

    this.walkForwardDist = 0;
    this.walkBobY = 0;
    this.walkRollRad = 0;
    this.camera.position.set(0, 0, 0);
    this.syncResponsiveFov(this.activeSpace);
    this.renderLoop.markDirty('glsl-transition');
  }

  private ensureWalkLoopRunning(): void {
    if (!this.walkModeActive) return;
    this.renderLoop.startInertia((dtSec) => {
      if (!this.walkModeActive) return false;
      const state = this.walkLocomotion.step(dtSec);
      this.walkForwardDist = state.forwardDist;
      this.walkBobY = state.bobY;
      this.walkRollRad = state.rollRad;
      this.camera.fov = MathUtils.clamp(this.baseFittedFov + state.fovDeltaDeg, 30, 82);
      this.camera.updateProjectionMatrix();
      this.walkProgressFill.style.transform = `scaleX(${Math.max(0.03, state.progress01).toFixed(3)})`;
      return state.isMoving;
    });
  }

  private updateWalkRouteLabels(): void {
    this.walkRoomFrom.textContent = this.activeSpace.name;
    const nextSpace = getSpaceById(this.tour, this.resolveNextWalkSpaceId());
    this.walkRoomNext.textContent = nextSpace?.name ?? 'Siguiente sala';
  }

  private resolvePrevWalkSpaceId(): string {
    const idx = this.tour.spaces.findIndex((s) => s.id === this.activeSpace.id);
    const prevIdx = (idx - 1 + this.tour.spaces.length) % this.tour.spaces.length;
    return this.tour.spaces[prevIdx]?.id ?? this.activeSpace.id;
  }

  private async toggleArMode(): Promise<void> {
    if (this.arModeActive) {
      this.exitArMode();
      return;
    }

    if (this.walkModeActive) this.exitWalkMode();
    if (this.autoTour.isActive()) {
      this.autoTour.stop();
    }

    this.arModeActive = true;
    this.arPortalImmersed = false;
    this.arPortalSteps = 0;
    this.walkDepthLevel = 0;
    this.walkForwardDist = 0;
    this.walkBobY = 0;
    this.arBtn.classList.add('is-active');
    this.arHud.hidden = false;
    this.arNoteEl.hidden = true;
    this.arMotionFill.style.transform = 'scaleX(0.06)';
    this.updateArStepDots(0);
    this.setPanelsHidden(true);
    trackAnalyticsEvent({ type: 'ar_camera_start', spaceId: this.activeSpace.id });

    this.setSensorBadge(this.arBadgeCam, '📷 Abriendo...', 'neutral');
    this.setSensorBadge(this.arBadgeGyro, '🧭 Giro...', 'neutral');
    this.setSensorBadge(this.arBadgeStep, '👣 Pasos...', 'neutral');

    // Solicitamos cámara, giroscopio y acelerómetro EN PARALELO dentro del mismo clic
    // (imprescindible en iOS Safari, donde esperar cualquier promesa previa invalida requestPermission).
    this.renderer.setClearColor(0x000000, 0);
    const gyroPromise = this.gyroController.enable();
    const stepPromise = this.stepWalk.enable();
    const camPromise = this.cameraAr.start('environment');

    const [gyroOk, stepOk, camResult] = await Promise.all([gyroPromise, stepPromise, camPromise]);
    if (!this.arModeActive) return;

    if (camResult.ok) {
      const label = camResult.facingMode === 'user' ? '📷 Frontal OK' : '📷 Cámara OK';
      this.setSensorBadge(this.arBadgeCam, label, 'ok');
    } else {
      this.setSensorBadge(this.arBadgeCam, '📷 Sin cámara', 'warn');
      if (camResult.message) {
        this.arNoteEl.textContent = camResult.message;
        this.arNoteEl.hidden = false;
      }
    }

    if (gyroOk) {
      this.gyroBtn.classList.add('is-active');
      this.setSensorBadge(this.arBadgeGyro, '🧭 Giro listo', 'ok');
    } else {
      this.setSensorBadge(this.arBadgeGyro, '🧭 Arrastra 360°', 'warn');
    }

    if (stepOk) {
      this.setSensorBadge(this.arBadgeStep, '👣 Camina', 'ok');
    } else {
      this.setSensorBadge(this.arBadgeStep, '👣 Modo táctil', 'warn');
    }

    // Diagnóstico tras 2.2s: si el navegador (p. ej. PC) no entrega eventos de acelerómetro, avisamos
    if (this.arSensorCheckTimer !== null) clearTimeout(this.arSensorCheckTimer);
    this.arSensorCheckTimer = setTimeout(() => {
      if (!this.arModeActive) return;
      if (!this.stepWalk.hasReceivedEvent()) {
        this.setSensorBadge(this.arBadgeStep, '👣 Táctil / ↑↓', 'warn');
        if (this.arNoteEl.hidden) {
          this.arNoteEl.textContent =
            'Este equipo no envió datos de acelerómetro. Camina tocando «👣 Avanzar» o con teclas ↑ / ↓.';
          this.arNoteEl.hidden = false;
        }
      }
      if (!this.gyroController.hasReceivedData()) {
        this.setSensorBadge(this.arBadgeGyro, '🧭 Arrastra 360°', 'warn');
      }
    }, 2200);

    this.arOpacitySlider.value = '82';
    this.shaderBundle.uniforms.uArOpacity.value = 0.82;
    this.animatePortalRadius(0.42);
    this.arStatusEl.textContent = '🚪 Portal 1820 abierto · Camina 3 pasos hacia adelante (0/3)';
  }

  private async switchArCamera(): Promise<void> {
    if (!this.arModeActive) return;
    this.setSensorBadge(this.arBadgeCam, '📷 Cambiando...', 'neutral');
    const result = this.cameraAr.isActive()
      ? await this.cameraAr.switchCamera()
      : await this.cameraAr.start('environment');

    if (result.ok) {
      const label = result.facingMode === 'user' ? '📷 Frontal OK' : '📷 Cámara OK';
      this.setSensorBadge(this.arBadgeCam, label, 'ok');
      this.arNoteEl.hidden = true;
    } else {
      this.setSensorBadge(this.arBadgeCam, '📷 Sin cámara', 'warn');
      if (result.message) {
        this.arNoteEl.textContent = result.message;
        this.arNoteEl.hidden = false;
      }
    }
  }

  private exitArMode(): void {
    if (!this.arModeActive) return;
    this.arModeActive = false;
    this.arPortalImmersed = false;
    this.arPortalSteps = 0;
    this.walkDepthLevel = 0;
    this.walkForwardDist = 0;
    this.walkBobY = 0;

    if (this.arSensorCheckTimer !== null) {
      clearTimeout(this.arSensorCheckTimer);
      this.arSensorCheckTimer = null;
    }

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
    this.miniDock.hidden = !this.panelsHidden;

    this.camera.position.set(0, 0, 0);
    this.syncResponsiveFov(this.activeSpace);
    this.renderer.setClearColor(0x0e0e10, 1);
    this.shaderBundle.uniforms.uArOpacity.value = 1.0;
    this.shaderBundle.uniforms.uPortalRadius.value = 2.0;
    this.renderLoop.markDirty('glsl-transition');
  }

  private toggleArPortalImmersion(): void {
    if (!this.arModeActive) return;
    this.arPortalImmersed = !this.arPortalImmersed;
    this.arPortalSteps = 0;
    this.walkDepthLevel = 0;
    this.animateWalkCamera(0, this.baseFittedFov, false);
    this.updateArStepDots(0);

    if (this.arPortalImmersed) {
      this.animatePortalRadius(1.85);
      this.arStatusEl.textContent = `✦ Dentro de ${this.activeSpace.name} · Gira y camina para recorrer la casa`;
    } else {
      this.animatePortalRadius(0.42);
      this.arStatusEl.textContent = '🚪 Portal 1820 abierto · Camina 3 pasos hacia adelante (0/3)';
    }
  }

  /**
   * Cada paso real (acelerómetro o botón táctil):
   * - Antes de cruzar: expande el portal dorado y acerca la cámara hacia la puerta.
   * - Ya inmerso: avanza físicamente la posición 3D de la cámara dentro de la sala
   *   (con paralaje real frente a los hotspots + balanceo natural de pisada) y al 3.er paso
   *   cruza el umbral hacia el siguiente ambiente (o el portal hacia donde estés mirando).
   */
  private handleWalkStep(): void {
    if (!this.arModeActive) return;
    this.vibrateStep(16);

    this.arPortalSteps += 1;

    if (!this.arPortalImmersed) {
      this.updateArStepDots(Math.min(3, this.arPortalSteps));
      if (this.arPortalSteps === 1) {
        this.walkDepthLevel = 1;
        this.animatePortalRadius(0.64);
        this.animateWalkCamera(1.4, this.baseFittedFov - 4, true);
        this.arStatusEl.textContent = '🚪 Acercándote al portal de 1820... (1/3 pasos)';
      } else if (this.arPortalSteps === 2) {
        this.walkDepthLevel = 2;
        this.animatePortalRadius(0.96);
        this.animateWalkCamera(2.8, this.baseFittedFov - 8, true);
        this.arStatusEl.textContent = '🚪 ¡Un paso más para entrar a San Lorenzo! (2/3)';
      } else {
        this.arPortalImmersed = true;
        this.arPortalSteps = 0;
        this.walkDepthLevel = 0;
        this.animatePortalRadius(1.85);
        this.animateWalkCamera(0, this.baseFittedFov, true);
        this.updateArStepDots(0);
        this.arStatusEl.textContent = `✦ ¡Entraste a ${this.activeSpace.name}! Gira y camina para avanzar`;
      }
      return;
    }

    // Ya dentro de la sala: cada paso acerca físicamente la cámara hacia el fondo/puerta
    if (this.arPortalSteps === 1) {
      this.walkDepthLevel = 1;
      this.updateArStepDots(1);
      this.animateWalkCamera(1.8, this.baseFittedFov - 5.5, true);
      this.arStatusEl.textContent = `👣 Avanzando por ${this.activeSpace.name} (1/3 pasos)`;
    } else if (this.arPortalSteps === 2) {
      this.walkDepthLevel = 2;
      this.updateArStepDots(2);
      this.animateWalkCamera(3.5, this.baseFittedFov - 11, true);
      const nextSpace = getSpaceById(this.tour, this.resolveNextWalkSpaceId());
      this.arStatusEl.textContent = `👣 Un paso más para pasar a ${nextSpace?.name ?? 'la siguiente sala'} (2/3)`;
    } else {
      this.arPortalSteps = 0;
      this.updateArStepDots(3);
      const targetId = this.resolveNextWalkSpaceId();
      const targetSpace = getSpaceById(this.tour, targetId);
      this.arStatusEl.textContent = `👣 Entrando a ${targetSpace?.name ?? 'la siguiente sala'}...`;
      this.animateWalkCamera(4.8, this.baseFittedFov - 14, true);

      void this.navigateToSpace(targetId, { walkDolly: true }).then(() => {
        if (this.arModeActive) {
          this.updateArStepDots(0);
          this.arStatusEl.textContent = `✦ Ahora en ${this.activeSpace.name} · Gira y sigue caminando`;
        }
      });
    }
  }

  private handleWalkBackStep(): void {
    if (!this.arModeActive) return;
    this.vibrateStep(10);

    if (!this.arPortalImmersed) {
      this.arPortalSteps = Math.max(0, this.arPortalSteps - 1);
      this.walkDepthLevel = this.arPortalSteps;
      this.updateArStepDots(this.arPortalSteps);
      const targetRadius = this.arPortalSteps === 0 ? 0.42 : 0.64;
      this.animatePortalRadius(targetRadius);
      this.animateWalkCamera(this.arPortalSteps * 1.4, this.baseFittedFov - this.arPortalSteps * 4, true);
      this.arStatusEl.textContent = `🚪 Portal 1820 · (${this.arPortalSteps}/3 pasos)`;
      return;
    }

    if (this.arPortalSteps > 0) {
      this.arPortalSteps -= 1;
      this.walkDepthLevel = this.arPortalSteps;
      this.updateArStepDots(this.arPortalSteps);
      const targetDist = this.arPortalSteps === 0 ? 0 : 1.8;
      this.animateWalkCamera(targetDist, this.baseFittedFov - this.arPortalSteps * 5.5, true);
      this.arStatusEl.textContent = `↩ Retrocediste en ${this.activeSpace.name} (${this.arPortalSteps}/3 pasos)`;
    } else {
      // Desde la entrada de la sala retrocede a la sala anterior del circuito
      const idx = this.tour.spaces.findIndex((s) => s.id === this.activeSpace.id);
      const prevIdx = (idx - 1 + this.tour.spaces.length) % this.tour.spaces.length;
      const prevSpace = this.tour.spaces[prevIdx];
      if (prevSpace && prevSpace.id !== this.activeSpace.id) {
        this.arStatusEl.textContent = `↩ Volviendo a ${prevSpace.name}...`;
        void this.navigateToSpace(prevSpace.id, { walkDolly: true }).then(() => {
          if (this.arModeActive) {
            this.updateArStepDots(0);
            this.arStatusEl.textContent = `✦ Ahora en ${this.activeSpace.name} · Gira y camina`;
          }
        });
      }
    }
  }

  /**
   * Elige la siguiente sala al caminar:
   * 1. Si miras hacia un portal concreto de la sala (±30°), cruzas exactamente esa puerta.
   * 2. Si no, recorre el circuito completo de las 6 salas de la casona sin bucles.
   */
  private resolveNextWalkSpaceId(): string {
    const lookX = -Math.sin(this.yawRad);
    const lookZ = -Math.cos(this.yawRad);

    let bestPortalTarget: string | null = null;
    let bestDot = Math.cos(MathUtils.degToRad(30));

    for (const portal of this.activeSpace.portals) {
      const len = Math.hypot(portal.position.x, portal.position.z);
      if (len < 0.001) continue;
      const dot = (portal.position.x / len) * lookX + (portal.position.z / len) * lookZ;
      if (dot > bestDot) {
        bestDot = dot;
        bestPortalTarget = portal.targetSpaceId;
      }
    }

    if (bestPortalTarget) return bestPortalTarget;

    const idx = this.tour.spaces.findIndex((s) => s.id === this.activeSpace.id);
    const nextIdx = (idx + 1) % this.tour.spaces.length;
    return this.tour.spaces[nextIdx]?.id ?? this.activeSpace.id;
  }

  private animateWalkCamera(targetDist: number, targetFov: number, withStrideBob: boolean): void {
    const startDist = this.walkForwardDist;
    const startFov = this.camera.fov;
    const clampedTargetFov = MathUtils.clamp(targetFov, 30, 82);

    this.renderLoop.startTransition('ar-walk-stride', 340, (t) => {
      const eased = 1 - Math.pow(1 - t, 3);
      this.walkForwardDist = startDist + (targetDist - startDist) * eased;
      this.walkBobY = withStrideBob ? Math.sin(t * Math.PI) * -0.26 : 0;
      this.camera.fov = startFov + (clampedTargetFov - startFov) * eased;
      this.camera.updateProjectionMatrix();
    });
  }

  private updateArStepDots(filledCount: number): void {
    for (let i = 0; i < this.arStepDots.length; i++) {
      this.arStepDots[i]?.classList.toggle('is-filled', i < filledCount);
    }
  }

  private setSensorBadge(
    el: HTMLElement,
    text: string,
    tone: 'neutral' | 'ok' | 'warn'
  ): void {
    el.textContent = text;
    el.classList.toggle('is-ok', tone === 'ok');
    el.classList.toggle('is-warn', tone === 'warn');
  }

  private vibrateStep(ms: number): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignora si el navegador restringe vibración
      }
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
      this.miniRadar.setVisible(false);
      this.renderLoop.setXRPresenting(true);

      session.addEventListener('end', () => {
        this.hotspotLayer.setImmersive(false);
        this.bottomDrawer.setHiddenForVR(false);
        this.miniRadar.setVisible(true);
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
