import {
  AmbientLight,
  BufferAttribute,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
  type Object3D,
} from 'three';
import {
  GuideStateMachine,
  SSEEventSchema,
  type QuickChip,
  type Space,
  type TimePeriod,
  type VisemeCode,
} from '@visor/shared';

export type GuideLanguage = 'es' | 'en';

export interface GuideSpeechTelemetry {
  text: string;
  lang: GuideLanguage;
  voiceLevel: number;
  voiceEnabled: boolean;
}

export interface BottomDrawerCallbacks {
  onOpenSpacesModal: () => void;
  onRestoreGravity: () => void;
  onFocusFragment: () => void;
  onRequestHideDock?: () => void;
  onLanguageChange?: (lang: GuideLanguage) => void;
  onSpeechTelemetry?: (info: GuideSpeechTelemetry) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/**
 * Controlador del Mini-Canvas 3D del Avatar (Meshopt + Morph Targets Lip-Sync).
 *
 * REGLA ANTIGRAVEDAD:
 * - Solo se crea cuando el BottomDrawer está abierto.
 * - Carga exclusiva de geometría Meshopt (`GLTFLoader` + `MeshoptDecoder`) mediante
 *   importación diferida para no inflar el bundle inicial.
 * - Al cerrar el cajón ejecuta `dispose()` + `WEBGL_lose_context.loseContext()` y
 *   retira el `<canvas>` del DOM -> 0% GPU y 0 contextos WebGL activos en reposo.
 */
class IsolatedAvatarViewport {
  private readonly host: HTMLElement;
  private readonly modelUrl: string;
  private canvas: HTMLCanvasElement | null = null;
  private renderer: WebGLRenderer | null = null;
  private scene: Scene | null = null;
  private camera: PerspectiveCamera | null = null;
  private avatarRoot: Object3D | null = null;
  private morphMeshes: Mesh[] = [];
  private rafId: number | null = null;
  private active = false;
  private targetViseme: VisemeCode = 'sil';
  private targetIntensity = 0;
  private currentOpen = 0;

  constructor(host: HTMLElement, modelUrl: string) {
    this.host = host;
    this.modelUrl = modelUrl;
  }

  public async mount(): Promise<void> {
    if (this.active) return;
    this.active = true;

    const canvas = document.createElement('canvas');
    canvas.className = 'avatar-frame__canvas';
    canvas.width = 144;
    canvas.height = 144;
    this.host.appendChild(canvas);
    this.canvas = canvas;

    try {
      const renderer = new WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(72, 72, false);
      renderer.outputColorSpace = SRGBColorSpace;
      this.renderer = renderer;

      const scene = new Scene();
      const camera = new PerspectiveCamera(34, 1, 0.1, 20);
      camera.position.set(0, 0.12, 2.35);

      const keyLight = new DirectionalLight(0xffe1b8, 2.2);
      keyLight.position.set(1.5, 2.2, 2.5);
      const rimLight = new DirectionalLight(0xc89b54, 1.4);
      rimLight.position.set(-1.8, 0.8, -1.2);
      const ambient = new AmbientLight(0xfff4e6, 0.9);
      scene.add(keyLight, rimLight, ambient);

      this.scene = scene;
      this.camera = camera;

      const loaded = await this.tryLoadMeshoptAvatar();
      if (!this.active) {
        this.unmount();
        return;
      }

      // Si todavía no se ha subido `mariana-guide.glb`, desmontamos el contexto WebGL
      // para mostrar el retrato editorial real de Mariana con 0% GPU y onda sonora CSS/SVG.
      if (!loaded) {
        this.unmount();
        return;
      }

      this.renderSingleFrame();
    } catch {
      this.unmount();
    }
  }

  public setLipSync(viseme: VisemeCode, intensity: number): void {
    this.targetViseme = viseme;
    this.targetIntensity = intensity;
    if (this.active && this.rafId === null && (intensity > 0.05 || this.currentOpen > 0.02)) {
      this.rafId = requestAnimationFrame(this.tickLipSync);
    }
  }

  public unmount(): void {
    this.active = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj instanceof Mesh) {
          obj.geometry.dispose();
          const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of materials) {
            mat.dispose();
          }
        }
      });
    }

    if (this.renderer) {
      const gl = this.renderer.getContext();
      this.renderer.dispose();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    this.canvas?.remove();
    this.canvas = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.avatarRoot = null;
    this.morphMeshes = [];
    this.currentOpen = 0;
  }

  private async tryLoadMeshoptAvatar(): Promise<boolean> {
    if (!this.scene) return false;
    try {
      const head = await fetch(this.modelUrl, { method: 'HEAD' });
      if (!head.ok) return false;
      const contentType = head.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) return false;

      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]);

      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);

      const gltf = await loader.loadAsync(this.modelUrl);
      if (!this.active || !this.scene) return false;

      this.avatarRoot = gltf.scene;
      this.avatarRoot.position.set(0, -1.45, 0);
      this.scene.add(this.avatarRoot);

      this.morphMeshes = [];
      this.avatarRoot.traverse((child) => {
        if (child instanceof Mesh && child.morphTargetDictionary && child.morphTargetInfluences) {
          this.morphMeshes.push(child);
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  private buildProceduralMorphBust(scene: Scene): void {
    const group = new Group();

    const headGeom = new SphereGeometry(0.46, 20, 16);
    const posAttr = headGeom.attributes.position;
    if (posAttr) {
      const mouthOpenPositions = new Float32Array(posAttr.array.length);
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        const jawMask = y < -0.05 && z > 0.15 ? 1 : 0;
        mouthOpenPositions[i * 3] = x;
        mouthOpenPositions[i * 3 + 1] = y - jawMask * 0.12;
        mouthOpenPositions[i * 3 + 2] = z + jawMask * 0.04;
      }
      headGeom.morphAttributes.position = [new BufferAttribute(mouthOpenPositions, 3)];
    }

    const headMat = new MeshStandardMaterial({
      color: 0xd9b38c,
      roughness: 0.45,
      metalness: 0.15,
    });
    const headMesh = new Mesh(headGeom, headMat);
    headMesh.morphTargetDictionary = { mouthOpen: 0 };
    headMesh.morphTargetInfluences = [0];
    headMesh.position.set(0, 0.22, 0);

    const haloGeom = new TorusGeometry(0.68, 0.028, 12, 48);
    const haloMat = new MeshStandardMaterial({
      color: 0xc89b54,
      emissive: 0x5c3c10,
      metalness: 0.85,
      roughness: 0.22,
    });
    const haloMesh = new Mesh(haloGeom, haloMat);
    haloMesh.position.set(0, 0.16, 0);
    haloMesh.rotation.x = 0.22;

    const torsoGeom = new CylinderGeometry(0.32, 0.56, 0.65, 18);
    const torsoMat = new MeshStandardMaterial({
      color: 0x3b2d22,
      roughness: 0.72,
    });
    const torso = new Mesh(torsoGeom, torsoMat);
    torso.position.set(0, -0.42, 0);

    group.add(headMesh, haloMesh, torso);
    scene.add(group);
    this.avatarRoot = group;
    this.morphMeshes = [headMesh];
  }

  private readonly tickLipSync = (): void => {
    this.rafId = null;
    if (!this.active || !this.renderer || !this.scene || !this.camera) return;

    const visemeScale =
      this.targetViseme === 'aa'
        ? 1.0
        : this.targetViseme === 'oh'
          ? 0.82
          : this.targetViseme === 'ee'
            ? 0.62
            : this.targetViseme === 'oo'
              ? 0.55
              : this.targetViseme === 'ff'
                ? 0.35
                : 0;

    const goal = visemeScale * this.targetIntensity;
    this.currentOpen += (goal - this.currentOpen) * 0.35;

    for (const mesh of this.morphMeshes) {
      const dict = mesh.morphTargetDictionary;
      const influences = mesh.morphTargetInfluences;
      if (!dict || !influences) continue;

      const idx = dict.mouthOpen ?? dict.jawOpen ?? dict.viseme_aa ?? dict.viseme_O ?? 0;
      if (idx < influences.length) {
        influences[idx] = this.currentOpen;
      }
    }

    if (this.avatarRoot) {
      this.avatarRoot.rotation.y =
        Math.sin(performance.now() * 0.0025) * 0.14 * Math.max(0.2, this.currentOpen);
    }

    this.renderSingleFrame();

    if (goal > 0.02 || this.currentOpen > 0.02) {
      this.rafId = requestAnimationFrame(this.tickLipSync);
    }
  };

  private renderSingleFrame(): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    this.renderer.render(this.scene, this.camera);
  }
}

/**
 * BottomDrawer — Cajón dinámico unificado "La Guía" con Voz Real ES/EN, Micrófono y SSE.
 *
 * Coordina la máquina de estados exclusiva (`GuideStateMachine`) de @visor/shared:
 * - Narración bilingüe con voz natural (Web Speech API o MP3) sincronizada con subtítulos y lip-sync.
 * - Al preguntar por texto, chip o micrófono, cancela automáticamente la voz del relato.
 * - Mini-canvas 3D del avatar confinado al estado abierto (0% GPU cuando se repliega).
 */
export class BottomDrawer {
  private readonly root: HTMLElement;
  private readonly avatarHost: HTMLElement;
  private readonly stateBadgeEl: HTMLElement;
  private readonly transcriptEl: HTMLElement;
  private readonly chipsEl: HTMLElement;
  private readonly narrateBtn: HTMLButtonElement;
  private readonly langBtn: HTMLButtonElement;
  private readonly voiceToggleBtn: HTMLButtonElement;
  private readonly micBtn: HTMLButtonElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly formEl: HTMLFormElement;
  private readonly inputEl: HTMLInputElement;

  private readonly fsm: GuideStateMachine;
  private readonly avatarViewport: IsolatedAvatarViewport;
  private readonly callbacks: BottomDrawerCallbacks;
  private readonly sessionId: string;
  private readonly spaceCount: number;
  private readonly speechRecognitionCtor: SpeechRecognitionCtor | null;

  private tourId = 'casa-moto-mendez';
  private activeSpace: Space;
  private activePeriod: TimePeriod;
  private focusedHotspotId: string | null = null;
  private isOpen = true;
  private lang: GuideLanguage = 'es';
  private voiceEnabled = true;

  private streamAbort: AbortController | null = null;
  private narrationAudio: HTMLAudioElement | null = null;
  private narrationTimer: ReturnType<typeof setInterval> | null = null;
  private speechLipTimer: ReturnType<typeof setInterval> | null = null;
  private activeRecognition: SpeechRecognitionLike | null = null;
  private narrationElapsedSec = 0;
  private activeCueIndex = -1;
  private onNarrationFinishedCallback: (() => void) | null = null;
  private readonly avatarFrameEl: HTMLElement;

  constructor(
    host: HTMLElement,
    params: {
      tourId: string;
      initialSpace: Space;
      initialPeriod: TimePeriod;
      spaceCount: number;
      guideName: string;
      avatarModelUrl: string;
      callbacks: BottomDrawerCallbacks;
    }
  ) {
    this.tourId = params.tourId;
    this.activeSpace = params.initialSpace;
    this.activePeriod = params.initialPeriod;
    this.spaceCount = params.spaceCount;
    this.callbacks = params.callbacks;
    this.sessionId = this.createSessionId();
    this.speechRecognitionCtor = this.resolveSpeechRecognition();

    this.fsm = new GuideStateMachine(params.initialSpace.id, params.initialPeriod);

    this.root = document.createElement('aside');
    this.root.className = 'guide-drawer glass-panel is-open';
    this.root.setAttribute('aria-label', 'Panel de la guía interactiva Mariana');
    this.root.innerHTML = `
      <div class="guide-drawer__topbar">
        <button type="button" class="guide-drawer__handle-btn" aria-expanded="true" aria-label="Ocultar panel de guía">
          <span class="guide-drawer__handle" aria-hidden="true"></span>
        </button>
        <button type="button" class="guide-drawer__hide-btn" data-hide-dock aria-label="Ocultar paneles para ver la escena limpia">
          ⌄ Ocultar
        </button>
      </div>

      <div class="guide-drawer__body">
        <div class="guide-drawer__main">
          <div class="avatar-column">
            <div class="avatar-frame" aria-hidden="true">
              <div class="avatar-frame__wave"></div>
              <img
                class="avatar-frame__photo"
                src="/assets/images/hotspots/mariana-portrait.webp"
                alt="Mariana · Guía IA"
                loading="eager"
              />
              <div class="avatar-frame__canvas-host"></div>
            </div>
            <span class="avatar-label">
              <span class="status-dot"></span>
              ${params.guideName} · Guía
            </span>
          </div>

          <div class="guide-transcript">
            <div class="guide-transcript__head">
              <strong class="guide-transcript__title">${params.guideName} · Guía IA</strong>
              <div class="guide-transcript__actions">
                <button type="button" class="mini-pill-btn" data-lang-btn title="Cambiar idioma ES / EN">ES</button>
                <button type="button" class="mini-pill-btn is-on" data-voice-btn title="Activar o silenciar voz">🔊</button>
                <span class="guide-state-pill">En espera</span>
                <button type="button" class="narrate-btn" aria-label="Reproducir o pausar relato">
                  ▶ Relato
                </button>
              </div>
            </div>
            <p class="guide-transcript__text" aria-live="polite"></p>
          </div>
        </div>

        <form class="guide-input-row" autocomplete="off">
          <input
            type="text"
            class="guide-input"
            name="question"
            maxlength="280"
            placeholder="Pregúntale a ${params.guideName} sobre esta sala..."
            aria-label="Pregunta para la guía IA"
          />
          <button type="button" class="guide-mic-btn" data-mic-btn aria-label="Preguntar por voz" ${
            this.speechRecognitionCtor ? '' : 'hidden'
          }>🎤</button>
          <button type="submit" class="guide-send-btn" aria-label="Enviar pregunta">✦</button>
        </form>

        <div class="guide-chips" role="group" aria-label="Acciones rápidas de la guía"></div>
      </div>
    `;

    host.appendChild(this.root);

    this.avatarFrameEl = this.requireEl('.avatar-frame');
    this.avatarHost = this.requireEl('.avatar-frame__canvas-host');
    this.stateBadgeEl = this.requireEl('.guide-state-pill');
    this.transcriptEl = this.requireEl('.guide-transcript__text');
    this.chipsEl = this.requireEl('.guide-chips');
    this.narrateBtn = this.requireEl('.narrate-btn') as HTMLButtonElement;
    this.langBtn = this.requireEl('[data-lang-btn]') as HTMLButtonElement;
    this.voiceToggleBtn = this.requireEl('[data-voice-btn]') as HTMLButtonElement;
    this.micBtn = this.requireEl('[data-mic-btn]') as HTMLButtonElement;
    this.toggleBtn = this.requireEl('.guide-drawer__handle-btn') as HTMLButtonElement;
    this.formEl = this.requireEl('.guide-input-row') as HTMLFormElement;
    this.inputEl = this.requireEl('.guide-input') as HTMLInputElement;

    this.avatarViewport = new IsolatedAvatarViewport(this.avatarHost, params.avatarModelUrl);

    this.bindEvents();
    this.fsm.subscribe((snapshot, effects) => this.handleStateUpdate(snapshot, effects));

    this.setDefaultTranscript();
    this.renderChips();
    void this.avatarViewport.mount();
  }

  /**
   * Desbloquea el motor de síntesis de voz del navegador tras el primer gesto del usuario.
   */
  public unlockAudio(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  }

  public startNarration(onComplete?: () => void): void {
    this.onNarrationFinishedCallback = onComplete ?? null;
    if (!this.isOpen) this.setOpen(true);
    const firstCue = this.getCueText(0);
    this.fsm.dispatch({
      type: 'START_NARRATION',
      payload: {
        spaceId: this.activeSpace.id,
        trackId: this.activeSpace.narration.trackId,
        period: this.activePeriod,
        initialSubtitle: firstCue,
      },
    });
  }

  public getLanguage(): GuideLanguage {
    return this.lang;
  }

  public toggleLanguage(): void {
    this.lang = this.lang === 'es' ? 'en' : 'es';
    this.langBtn.textContent = this.lang.toUpperCase();
    this.callbacks.onLanguageChange?.(this.lang);
    this.inputEl.placeholder =
      this.lang === 'en'
        ? 'Ask Mariana about this room...'
        : 'Pregúntale a Mariana sobre esta sala...';

    if (this.fsm.getState() === 'narrating') {
      this.startNarration(this.onNarrationFinishedCallback ?? undefined);
    } else if (this.fsm.getState() === 'idle') {
      this.setDefaultTranscript();
    }
    this.emitSpeechTelemetry(0);
  }

  public toggleVoice(): void {
    this.voiceEnabled = !this.voiceEnabled;
    this.voiceToggleBtn.textContent = this.voiceEnabled ? '🔊' : '🔇';
    this.voiceToggleBtn.classList.toggle('is-on', this.voiceEnabled);
    if (!this.voiceEnabled) {
      this.cancelSpeech();
    }
    this.emitSpeechTelemetry(0);
  }

  public stopNarration(): void {
    this.onNarrationFinishedCallback = null;
    if (this.fsm.getState() === 'narrating') {
      this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'user_paused' } });
    } else {
      this.cancelSpeech();
    }
  }

  public setSpace(space: Space, period: TimePeriod): void {
    this.activeSpace = space;
    this.activePeriod = period;
    this.focusedHotspotId = null;

    this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'space_changed' } });
    this.setDefaultTranscript();
    this.renderChips();
  }

  public setPeriod(period: TimePeriod): void {
    this.activePeriod = period;
    if (this.fsm.getState() === 'idle') {
      this.setDefaultTranscript();
    }
  }

  public setFocusedHotspot(hotspotId: string | null): void {
    this.focusedHotspotId = hotspotId;
  }

  public askAbout(question: string, chipId?: string): void {
    if (!this.isOpen) this.setOpen(true);
    this.fsm.dispatch({
      type: 'USER_QUESTION',
      payload: {
        spaceId: this.activeSpace.id,
        period: this.activePeriod,
        question,
        sessionId: this.sessionId,
        chipId,
      },
    });
  }

  public setOpen(open: boolean): void {
    if (this.isOpen === open) return;
    this.isOpen = open;
    this.root.classList.toggle('is-open', open);
    this.root.classList.toggle('is-collapsed', !open);
    this.toggleBtn.setAttribute('aria-expanded', String(open));

    if (open) {
      void this.avatarViewport.mount();
    } else {
      this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'drawer_closed' } });
      this.avatarViewport.unmount();
    }
  }

  public setHiddenForVR(hidden: boolean): void {
    this.root.hidden = hidden;
    if (hidden) {
      this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'drawer_closed' } });
      this.avatarViewport.unmount();
    } else if (this.isOpen) {
      void this.avatarViewport.mount();
    }
  }

  public dispose(): void {
    this.abortStream();
    this.stopNarrationPlayback();
    this.stopMicrophone();
    this.cancelSpeech();
    this.avatarViewport.unmount();
    this.root.remove();
  }

  private bindEvents(): void {
    this.root.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    this.toggleBtn.addEventListener('click', () => {
      if (this.callbacks.onRequestHideDock) {
        this.callbacks.onRequestHideDock();
      } else {
        this.setOpen(!this.isOpen);
      }
    });

    this.root.querySelector('[data-hide-dock]')?.addEventListener('click', () => {
      if (this.callbacks.onRequestHideDock) {
        this.callbacks.onRequestHideDock();
      } else {
        this.setOpen(false);
      }
    });

    this.langBtn.addEventListener('click', () => this.toggleLanguage());
    this.voiceToggleBtn.addEventListener('click', () => this.toggleVoice());

    this.micBtn.addEventListener('click', () => {
      if (this.fsm.getState() === 'listening') {
        this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'cancelled' } });
      } else {
        this.fsm.dispatch({
          type: 'START_LISTENING',
          payload: { spaceId: this.activeSpace.id, period: this.activePeriod },
        });
      }
    });

    this.narrateBtn.addEventListener('click', () => {
      if (this.fsm.getState() === 'narrating') {
        this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'user_paused' } });
      } else {
        this.startNarration();
      }
    });

    this.formEl.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const question = this.inputEl.value.trim();
      if (question.length < 2) return;
      this.inputEl.value = '';
      this.askAbout(question);
    });
  }

  private handleStateUpdate(
    snapshot: ReturnType<GuideStateMachine['getSnapshot']>,
    effects: {
      pauseNarrationAudio: boolean;
      startNarrationTrackId: string | null;
      abortActiveStream: boolean;
      stopMicrophone: boolean;
      startMicrophone: boolean;
      startStreamRequest: {
        spaceId: string;
        period: TimePeriod;
        question: string;
        sessionId: string;
        chipId?: string;
      } | null;
    }
  ): void {
    // 1. Ejecutar efectos hardware exclusivos antes de iniciar el nuevo modo
    if (effects.pauseNarrationAudio) this.stopNarrationPlayback();
    if (effects.abortActiveStream) this.abortStream();
    if (effects.stopMicrophone) this.stopMicrophone();

    // 2. Actualizar interfaz y lip-sync / onda sonora reactiva
    const { state, context } = snapshot;
    this.root.dataset.guideState = state;
    this.avatarViewport.setLipSync(context.viseme, context.visemeIntensity);
    this.avatarFrameEl.style.setProperty('--voice-level', context.visemeIntensity.toFixed(2));

    const stateLabel =
      state === 'narrating'
        ? this.lang === 'en'
          ? 'Narrating'
          : 'Relatando'
        : state === 'chatting'
          ? this.lang === 'en'
            ? 'Answering'
            : 'Respondiendo'
          : state === 'listening'
            ? this.lang === 'en'
              ? 'Listening...'
              : 'Escuchando...'
            : this.lang === 'en'
              ? 'Ready'
              : 'En espera';

    this.stateBadgeEl.textContent = stateLabel;
    this.narrateBtn.textContent =
      state === 'narrating'
        ? this.lang === 'en'
          ? '❚❚ Pause'
          : '❚❚ Pausar'
        : this.lang === 'en'
          ? '▶ Guide'
          : '▶ Relato';
    this.micBtn.classList.toggle('is-listening', state === 'listening');

    if (context.lastError) {
      this.transcriptEl.textContent = `«${context.lastError.message}»`;
    } else if (context.currentSubtitle) {
      this.transcriptEl.textContent = `«${context.currentSubtitle}»`;
    }
    this.emitSpeechTelemetry(context.visemeIntensity, context.currentSubtitle);

    // 3. Disparar el flujo ganador (nunca audio + chat + micro al mismo tiempo)
    if (effects.startNarrationTrackId) {
      this.startNarrationPlayback();
    }

    if (effects.startMicrophone) {
      this.startMicrophoneListening();
    }

    if (effects.startStreamRequest) {
      this.cancelSpeech();
      void this.runSSEQuestionStream(effects.startStreamRequest);
    }
  }

  private startNarrationPlayback(): void {
    this.stopNarrationPlayback();
    this.narrationElapsedSec = 0;
    this.activeCueIndex = -1;

    const cues = this.activeSpace.narration.cues;
    const duration = this.activeSpace.narration.durationSec;

    // Si hay voz activa y Web Speech disponible, narra cue por cue con voz real ES/EN
    if (this.voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.speakNarrationCueSequence(0);
      return;
    }

    // Modo silencioso sincronizado por subtítulos + lip-sync (si el usuario silenció la voz)
    const visemeCycle: VisemeCode[] = ['aa', 'ee', 'oh', 'ff', 'oo'];
    let tickIdx = 0;

    this.narrationTimer = setInterval(() => {
      if (this.fsm.getState() !== 'narrating') {
        this.stopNarrationPlayback();
        return;
      }

      this.narrationElapsedSec += 0.25;
      const cueIdx = cues.findIndex(
        (c) => this.narrationElapsedSec >= c.startSec && this.narrationElapsedSec < c.endSec
      );
      const resolvedIdx = cueIdx >= 0 ? cueIdx : cues.length - 1;
      const viseme = visemeCycle[tickIdx % visemeCycle.length] ?? 'aa';
      tickIdx += 1;

      this.fsm.dispatch({
        type: 'AUDIO_CHUNK',
        payload: {
          subtitle: this.getCueText(resolvedIdx),
          audioTimeSec: this.narrationElapsedSec,
          viseme,
          intensity: 0.72,
        },
      });

      if (this.narrationElapsedSec >= duration) {
        const doneCb = this.onNarrationFinishedCallback;
        this.onNarrationFinishedCallback = null;
        this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'completed' } });
        doneCb?.();
      }
    }, 250);
  }

  private speakNarrationCueSequence(cueIndex: number): void {
    const cues = this.activeSpace.narration.cues;
    if (this.fsm.getState() !== 'narrating' || cueIndex >= cues.length) {
      this.stopSpeechLipTimer();
      if (this.fsm.getState() === 'narrating') {
        const doneCb = this.onNarrationFinishedCallback;
        this.onNarrationFinishedCallback = null;
        this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'completed' } });
        doneCb?.();
      }
      return;
    }

    this.activeCueIndex = cueIndex;
    const text = this.getCueText(cueIndex);

    this.fsm.dispatch({
      type: 'AUDIO_CHUNK',
      payload: { subtitle: text, viseme: 'aa', intensity: 0.78 },
    });

    this.speakUtterance(text, () => {
      if (this.fsm.getState() === 'narrating' && this.activeCueIndex === cueIndex) {
        this.speakNarrationCueSequence(cueIndex + 1);
      }
    });
  }

  private speakUtterance(text: string, onDone?: () => void): void {
    if (!this.voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onDone?.();
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = this.lang === 'en' ? 'en-US' : 'es-BO';
    utterance.rate = 0.98;
    utterance.pitch = 1.02;

    const voice = this.pickBestVoice(this.lang);
    if (voice) utterance.voice = voice;

    const visemes: VisemeCode[] = ['aa', 'ee', 'oh', 'oo', 'ff'];
    let step = 0;

    this.stopSpeechLipTimer();
    utterance.onstart = () => {
      this.speechLipTimer = setInterval(() => {
        const v = visemes[step % visemes.length] ?? 'aa';
        const level = step % 2 === 0 ? 0.85 : 0.45;
        step += 1;
        this.avatarViewport.setLipSync(v, level);
        this.avatarFrameEl.style.setProperty('--voice-level', level.toFixed(2));
        this.emitSpeechTelemetry(level, text);
      }, 145);
    };

    const finish = (): void => {
      this.stopSpeechLipTimer();
      this.avatarViewport.setLipSync('sil', 0);
      this.avatarFrameEl.style.setProperty('--voice-level', '0');
      this.emitSpeechTelemetry(0, text);
      onDone?.();
    };

    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  }

  private pickBestVoice(lang: GuideLanguage): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) return null;

    const prefixes =
      lang === 'en'
        ? ['en-US', 'en-GB', 'en']
        : ['es-BO', 'es-AR', 'es-MX', 'es-ES', 'es'];

    for (const pref of prefixes) {
      const match = voices.find((v) => v.lang.toLowerCase().startsWith(pref.toLowerCase()));
      if (match) return match;
    }
    return null;
  }

  private startMicrophoneListening(): void {
    if (!this.speechRecognitionCtor) {
      this.fsm.dispatch({
        type: 'FAIL',
        payload: { code: 'MIC_UNSUPPORTED', message: 'Tu navegador no soporta dictado por voz.' },
      });
      return;
    }

    this.stopMicrophone();
    this.cancelSpeech();
    this.transcriptEl.textContent =
      this.lang === 'en' ? '«Listening to your question...»' : '«Escuchando tu pregunta...»';

    try {
      const recognition = new this.speechRecognitionCtor();
      recognition.lang = this.lang === 'en' ? 'en-US' : 'es-BO';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      this.activeRecognition = recognition;

      recognition.onresult = (ev) => {
        const transcript = ev.results[0]?.[0]?.transcript?.trim();
        this.activeRecognition = null;
        if (transcript && transcript.length >= 2) {
          this.askAbout(transcript);
        } else {
          this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'cancelled' } });
        }
      };

      recognition.onerror = () => {
        this.activeRecognition = null;
        this.fsm.dispatch({
          type: 'FAIL',
          payload: {
            code: 'MIC_ERROR',
            message:
              this.lang === 'en'
                ? 'Could not capture voice. You can type your question below.'
                : 'No se pudo captar audio. Puedes escribir tu pregunta abajo.',
          },
        });
      };

      recognition.onend = () => {
        if (this.fsm.getState() === 'listening') {
          this.activeRecognition = null;
          this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'cancelled' } });
        }
      };

      recognition.start();
    } catch {
      this.activeRecognition = null;
      this.fsm.dispatch({ type: 'FINISH', payload: { reason: 'cancelled' } });
    }
  }

  private stopMicrophone(): void {
    if (this.activeRecognition) {
      try {
        this.activeRecognition.abort();
      } catch {
        // Ignora errores si ya estaba detenido
      }
      this.activeRecognition = null;
    }
  }

  private stopNarrationPlayback(): void {
    this.activeCueIndex = -1;
    if (this.narrationTimer !== null) {
      clearInterval(this.narrationTimer);
      this.narrationTimer = null;
    }
    if (this.narrationAudio) {
      this.narrationAudio.pause();
      this.narrationAudio.src = '';
      this.narrationAudio = null;
    }
    this.cancelSpeech();
  }

  private cancelSpeech(): void {
    this.stopSpeechLipTimer();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  private stopSpeechLipTimer(): void {
    if (this.speechLipTimer !== null) {
      clearInterval(this.speechLipTimer);
      this.speechLipTimer = null;
    }
  }

  private abortStream(): void {
    if (this.streamAbort) {
      this.streamAbort.abort();
      this.streamAbort = null;
    }
  }

  private async runSSEQuestionStream(payload: {
    spaceId: string;
    period: TimePeriod;
    question: string;
    sessionId: string;
    chipId?: string;
  }): Promise<void> {
    this.abortStream();
    const controller = new AbortController();
    this.streamAbort = controller;

    this.transcriptEl.textContent =
      this.lang === 'en' ? '«Consulting historical archive...»' : '«Consultando archivo histórico...»';

    try {
      const response = await fetch('/api/guide/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: payload.sessionId,
          tourId: this.tourId,
          spaceId: payload.spaceId,
          period: payload.period,
          question: payload.question,
          ...(payload.chipId ? { chipId: payload.chipId } : {}),
          ...(this.focusedHotspotId ? { hotspotId: this.focusedHotspotId } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP_${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const rawBlocks = buffer.split('\n\n');
        buffer = rawBlocks.pop() ?? '';

        for (const block of rawBlocks) {
          this.processSSEBlock(block);
        }
      }
    } catch {
      if (controller.signal.aborted) return;

      const fallbackFact =
        this.activeSpace.historicalFacts.find((f) => f.period === this.activePeriod)?.claim ??
        this.activeSpace.summary;

      const offlineText = `${this.activeSpace.name}: ${fallbackFact}`;
      this.fsm.dispatch({
        type: 'FINISH',
        payload: { reason: 'completed', fullText: offlineText },
      });
      if (this.voiceEnabled) this.speakUtterance(offlineText);
    } finally {
      if (this.streamAbort === controller) {
        this.streamAbort = null;
      }
    }
  }

  private processSSEBlock(block: string): void {
    const dataLines = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());

    if (dataLines.length === 0) return;

    try {
      const json: unknown = JSON.parse(dataLines.join('\n'));
      const parsed = SSEEventSchema.safeParse(json);
      if (!parsed.success) return;

      const event = parsed.data;
      switch (event.type) {
        case 'token':
          this.fsm.dispatch({
            type: 'AUDIO_CHUNK',
            payload: { textDelta: event.delta },
          });
          break;
        case 'audio_cue':
          this.fsm.dispatch({
            type: 'AUDIO_CHUNK',
            payload: { viseme: event.viseme, intensity: event.intensity },
          });
          break;
        case 'done':
          this.fsm.dispatch({
            type: 'FINISH',
            payload: { reason: 'completed', fullText: event.fullText },
          });
          if (this.voiceEnabled && event.fullText.trim().length > 0) {
            this.speakUtterance(event.fullText);
          }
          break;
        case 'error':
          this.fsm.dispatch({
            type: 'FAIL',
            payload: { code: event.code, message: event.message },
          });
          break;
        case 'meta':
          break;
      }
    } catch {
      // Ignora paquetes incompletos o keep-alive
    }
  }

  private getCueText(index: number): string {
    const cue = this.activeSpace.narration.cues[index] ?? this.activeSpace.narration.cues[0];
    if (!cue) return this.activeSpace.summary;
    return this.lang === 'en' && cue.en ? cue.en : cue.es;
  }

  private renderChips(): void {
    this.chipsEl.innerHTML = '';

    const primaryChips: QuickChip[] = this.activeSpace.quickChips.slice(0, 2);
    for (const chip of primaryChips) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'guide-chip';
      const iconGlyph =
        chip.icon === 'spark'
          ? '✦'
          : chip.icon === 'arch'
            ? '⌘'
            : chip.icon === 'history'
              ? '◷'
              : '◎';
      btn.innerHTML = `<span class="guide-chip__icon" aria-hidden="true">${iconGlyph}</span><span>${chip.label}</span>`;
      btn.addEventListener('click', () => {
        if (chip.id === 'unir-fragmentos' || chip.id === 'explorar-arco') {
          this.callbacks.onFocusFragment();
        }
        this.askAbout(chip.prompt, chip.id);
      });
      this.chipsEl.appendChild(btn);
    }

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'guide-chip';
    restoreBtn.innerHTML = '<span class="guide-chip__icon" aria-hidden="true">↺</span><span>Hoy</span>';
    restoreBtn.addEventListener('click', () => this.callbacks.onRestoreGravity());
    this.chipsEl.appendChild(restoreBtn);

    const roomsBtn = document.createElement('button');
    roomsBtn.type = 'button';
    roomsBtn.className = 'guide-chip guide-chip--accent';
    roomsBtn.innerHTML = `<span class="guide-chip__icon" aria-hidden="true">⇆</span><span>Salas (${this.spaceCount})</span>`;
    roomsBtn.addEventListener('click', () => this.callbacks.onOpenSpacesModal());
    this.chipsEl.appendChild(roomsBtn);
  }

  private setDefaultTranscript(): void {
    const text = this.getCueText(0);
    this.transcriptEl.textContent = `«${text}»`;
    this.emitSpeechTelemetry(0, text);
  }

  private emitSpeechTelemetry(voiceLevel: number, explicitText?: string): void {
    const text =
      explicitText ??
      this.fsm.getSnapshot().context.currentSubtitle ??
      this.getCueText(0);
    this.callbacks.onSpeechTelemetry?.({
      text,
      lang: this.lang,
      voiceLevel,
      voiceEnabled: this.voiceEnabled,
    });
  }

  private resolveSpeechRecognition(): SpeechRecognitionCtor | null {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
  }

  private createSessionId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `visor-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  private requireEl(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Elemento faltante en BottomDrawer: ${selector}`);
    return el;
  }
}
