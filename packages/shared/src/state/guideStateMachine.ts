import type { TimePeriod, VisemeCode } from '../schemas/tour.schema.js';

/**
 * Estados exclusivos de la Guía Unificada (Sistema Antigravedad).
 * Regla de oro: nunca pueden coexistir narración MP3 y respuesta de chat activas.
 */
export type GuideState = 'idle' | 'narrating' | 'chatting' | 'listening';

export interface StartNarrationPayload {
  spaceId: string;
  trackId: string;
  period: TimePeriod;
  initialSubtitle?: string;
}

export interface UserQuestionPayload {
  spaceId: string;
  period: TimePeriod;
  question: string;
  sessionId: string;
  chipId?: string;
}

export interface StartListeningPayload {
  spaceId: string;
  period: TimePeriod;
}

export interface AudioChunkPayload {
  /** Fragmento incremental de texto (streaming SSE o subtítulo sincronizado) */
  textDelta?: string;
  /** Reemplazo completo de subtítulo actual (para cues de narración MP3) */
  subtitle?: string;
  /** Posición actual del audio de narración en segundos */
  audioTimeSec?: number;
  /** Visema y amplitud para lip-sync en el mini-canvas 3D */
  viseme?: VisemeCode;
  intensity?: number;
}

export interface FinishPayload {
  reason: 'completed' | 'cancelled' | 'drawer_closed' | 'space_changed' | 'user_paused';
  fullText?: string;
}

export interface FailPayload {
  code: string;
  message: string;
}

export type GuideEvent =
  | { type: 'START_NARRATION'; payload: StartNarrationPayload }
  | { type: 'USER_QUESTION'; payload: UserQuestionPayload }
  | { type: 'START_LISTENING'; payload: StartListeningPayload }
  | { type: 'AUDIO_CHUNK'; payload: AudioChunkPayload }
  | { type: 'FINISH'; payload: FinishPayload }
  | { type: 'FAIL'; payload: FailPayload };

/**
 * Efectos secundarios declarativos emitidos por cada transición.
 * Permiten desacoplar completamente la lógica de estado de DOM/Audio/Fetch.
 */
export interface GuideTransitionEffects {
  pauseNarrationAudio: boolean;
  startNarrationTrackId: string | null;
  abortActiveStream: boolean;
  stopMicrophone: boolean;
  startMicrophone: boolean;
  startStreamRequest: UserQuestionPayload | null;
}

export interface GuideContext {
  activeSpaceId: string | null;
  period: TimePeriod;
  activeTrackId: string | null;
  currentSubtitle: string;
  streamedText: string;
  lastQuestion: string | null;
  audioTimeSec: number;
  viseme: VisemeCode;
  visemeIntensity: number;
  /** Indica si la narración fue interrumpida automáticamente por una pregunta */
  narrationInterruptedByChat: boolean;
  lastError: FailPayload | null;
  updatedAt: number;
}

export interface GuideSnapshot {
  state: GuideState;
  context: GuideContext;
}

export interface GuideTransitionResult {
  snapshot: GuideSnapshot;
  changed: boolean;
  effects: GuideTransitionEffects;
}

/**
 * Matriz estricta de transiciones permitidas.
 * Cualquier evento fuera de esta tabla es ignorado de forma segura sin corromper el estado.
 */
export const VALID_TRANSITIONS: Readonly<
  Record<GuideState, Readonly<Partial<Record<GuideEvent['type'], GuideState>>>>
> = {
  idle: {
    START_NARRATION: 'narrating',
    USER_QUESTION: 'chatting',
    START_LISTENING: 'listening',
    FINISH: 'idle',
    FAIL: 'idle',
  },
  narrating: {
    START_NARRATION: 'narrating',
    USER_QUESTION: 'chatting', // Interrupción exclusiva: pausa el MP3 y abre streaming IA
    START_LISTENING: 'listening', // Pausa el MP3 y activa micrófono
    AUDIO_CHUNK: 'narrating',
    FINISH: 'idle',
    FAIL: 'idle',
  },
  chatting: {
    START_NARRATION: 'narrating', // Aborta SSE en curso y reanuda relato
    USER_QUESTION: 'chatting', // Aborta stream anterior y lanza nueva pregunta
    START_LISTENING: 'listening', // Aborta stream y escucha voz
    AUDIO_CHUNK: 'chatting',
    FINISH: 'idle',
    FAIL: 'idle',
  },
  listening: {
    START_NARRATION: 'narrating',
    USER_QUESTION: 'chatting', // Transcripción lista -> dispara pregunta al backend
    AUDIO_CHUNK: 'listening', // Nivel de micrófono / parcial de voz
    FINISH: 'idle',
    FAIL: 'idle',
  },
};

const EMPTY_EFFECTS: Readonly<GuideTransitionEffects> = {
  pauseNarrationAudio: false,
  startNarrationTrackId: null,
  abortActiveStream: false,
  stopMicrophone: false,
  startMicrophone: false,
  startStreamRequest: null,
};

export function createInitialGuideSnapshot(
  spaceId: string | null = null,
  period: TimePeriod = '1820'
): GuideSnapshot {
  return {
    state: 'idle',
    context: {
      activeSpaceId: spaceId,
      period,
      activeTrackId: null,
      currentSubtitle: '',
      streamedText: '',
      lastQuestion: null,
      audioTimeSec: 0,
      viseme: 'sil',
      visemeIntensity: 0,
      narrationInterruptedByChat: false,
      lastError: null,
      updatedAt: Date.now(),
    },
  };
}

export function canTransition(state: GuideState, eventType: GuideEvent['type']): boolean {
  return VALID_TRANSITIONS[state][eventType] !== undefined;
}

/**
 * Función reductora pura y determinista.
 * Garantiza exclusividad absoluta entre audio de narración, chat SSE y micrófono.
 */
export function transitionGuideState(
  current: GuideSnapshot,
  event: GuideEvent,
  now = Date.now()
): GuideTransitionResult {
  const nextState = VALID_TRANSITIONS[current.state][event.type];
  if (!nextState) {
    return {
      snapshot: current,
      changed: false,
      effects: { ...EMPTY_EFFECTS },
    };
  }

  const effects: GuideTransitionEffects = { ...EMPTY_EFFECTS };
  const prevCtx = current.context;

  switch (event.type) {
    case 'START_NARRATION': {
      // Si había chat o micrófono activo, se cortan limpiamente antes de sonar el relato
      if (current.state === 'chatting') effects.abortActiveStream = true;
      if (current.state === 'listening') effects.stopMicrophone = true;
      effects.startNarrationTrackId = event.payload.trackId;

      return {
        changed: true,
        effects,
        snapshot: {
          state: nextState,
          context: {
            ...prevCtx,
            activeSpaceId: event.payload.spaceId,
            period: event.payload.period,
            activeTrackId: event.payload.trackId,
            currentSubtitle: event.payload.initialSubtitle ?? prevCtx.currentSubtitle,
            narrationInterruptedByChat: false,
            lastError: null,
            updatedAt: now,
          },
        },
      };
    }

    case 'USER_QUESTION': {
      const interruptedNarration = current.state === 'narrating';
      if (interruptedNarration) effects.pauseNarrationAudio = true;
      if (current.state === 'chatting') effects.abortActiveStream = true;
      if (current.state === 'listening') effects.stopMicrophone = true;
      effects.startStreamRequest = event.payload;

      return {
        changed: true,
        effects,
        snapshot: {
          state: nextState,
          context: {
            ...prevCtx,
            activeSpaceId: event.payload.spaceId,
            period: event.payload.period,
            lastQuestion: event.payload.question,
            streamedText: '',
            viseme: 'sil',
            visemeIntensity: 0,
            narrationInterruptedByChat: interruptedNarration,
            lastError: null,
            updatedAt: now,
          },
        },
      };
    }

    case 'START_LISTENING': {
      if (current.state === 'narrating') effects.pauseNarrationAudio = true;
      if (current.state === 'chatting') effects.abortActiveStream = true;
      effects.startMicrophone = true;

      return {
        changed: true,
        effects,
        snapshot: {
          state: nextState,
          context: {
            ...prevCtx,
            activeSpaceId: event.payload.spaceId,
            period: event.payload.period,
            viseme: 'sil',
            visemeIntensity: 0,
            lastError: null,
            updatedAt: now,
          },
        },
      };
    }

    case 'AUDIO_CHUNK': {
      const { textDelta, subtitle, audioTimeSec, viseme, intensity } = event.payload;
      const nextStreamed =
        current.state === 'chatting' && textDelta !== undefined
          ? prevCtx.streamedText + textDelta
          : prevCtx.streamedText;

      const nextSubtitle =
        subtitle !== undefined
          ? subtitle
          : current.state === 'chatting' && textDelta !== undefined
            ? nextStreamed
            : prevCtx.currentSubtitle;

      return {
        changed: true,
        effects,
        snapshot: {
          state: nextState,
          context: {
            ...prevCtx,
            streamedText: nextStreamed,
            currentSubtitle: nextSubtitle,
            audioTimeSec: audioTimeSec ?? prevCtx.audioTimeSec,
            viseme: viseme ?? prevCtx.viseme,
            visemeIntensity: intensity ?? prevCtx.visemeIntensity,
            updatedAt: now,
          },
        },
      };
    }

    case 'FINISH': {
      if (current.state === 'narrating') effects.pauseNarrationAudio = true;
      if (current.state === 'chatting' && event.payload.reason !== 'completed') {
        effects.abortActiveStream = true;
      }
      if (current.state === 'listening') effects.stopMicrophone = true;

      const finalText = event.payload.fullText ?? prevCtx.streamedText;
      return {
        changed: current.state !== 'idle' || event.payload.fullText !== undefined,
        effects,
        snapshot: {
          state: 'idle',
          context: {
            ...prevCtx,
            streamedText: finalText,
            currentSubtitle:
              event.payload.reason === 'completed' && finalText.length > 0
                ? finalText
                : prevCtx.currentSubtitle,
            viseme: 'sil',
            visemeIntensity: 0,
            updatedAt: now,
          },
        },
      };
    }

    case 'FAIL': {
      if (current.state === 'narrating') effects.pauseNarrationAudio = true;
      if (current.state === 'chatting') effects.abortActiveStream = true;
      if (current.state === 'listening') effects.stopMicrophone = true;

      return {
        changed: true,
        effects,
        snapshot: {
          state: 'idle',
          context: {
            ...prevCtx,
            viseme: 'sil',
            visemeIntensity: 0,
            lastError: event.payload,
            updatedAt: now,
          },
        },
      };
    }
  }
}

export type GuideStateListener = (
  snapshot: GuideSnapshot,
  effects: GuideTransitionEffects,
  event: GuideEvent
) => void;

/**
 * Contenedor reactivo ligero sin dependencias (0 KB overhead en frontend/backend).
 */
export class GuideStateMachine {
  private snapshot: GuideSnapshot;
  private readonly listeners = new Set<GuideStateListener>();

  constructor(initialSpaceId: string | null = null, initialPeriod: TimePeriod = '1820') {
    this.snapshot = createInitialGuideSnapshot(initialSpaceId, initialPeriod);
  }

  public getSnapshot(): Readonly<GuideSnapshot> {
    return this.snapshot;
  }

  public getState(): GuideState {
    return this.snapshot.state;
  }

  public can(eventType: GuideEvent['type']): boolean {
    return canTransition(this.snapshot.state, eventType);
  }

  public dispatch(event: GuideEvent): GuideTransitionResult {
    const result = transitionGuideState(this.snapshot, event);
    if (result.changed) {
      this.snapshot = result.snapshot;
      for (const listener of this.listeners) {
        listener(this.snapshot, result.effects, event);
      }
    }
    return result;
  }

  public subscribe(listener: GuideStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
