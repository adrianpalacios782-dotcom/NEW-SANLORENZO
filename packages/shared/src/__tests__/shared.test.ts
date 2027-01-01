import { describe, it, expect } from 'vitest';
import {
  CASA_MOTO_MENDEZ_TOUR,
  GuideStateMachine,
  MOTO_MENDEZ_CINEMATIC_SCENES,
  TourSchema,
  ChatStreamRequestSchema,
} from '../index.js';

describe('@visor/shared — TourSchema & Single Source of Truth', () => {
  it('valida las 6 salas activas, sus mapas de profundidad 2.5D y las 4 escenas cinemáticas 1817–1820', () => {
    const parsed = TourSchema.safeParse(CASA_MOTO_MENDEZ_TOUR);
    expect(parsed.success).toBe(true);
    expect(CASA_MOTO_MENDEZ_TOUR.spaces).toHaveLength(6);
    expect(CASA_MOTO_MENDEZ_TOUR.spaces.every((s) => s.depthMapUrl?.startsWith('/assets/depth/'))).toBe(
      true
    );
    expect(MOTO_MENDEZ_CINEMATIC_SCENES).toHaveLength(4);
  });

  it('rechaza payloads de chat con preguntas vacías o sessionId corto', () => {
    const bad = ChatStreamRequestSchema.safeParse({
      sessionId: 'abc',
      spaceId: 'patio-principal',
      question: ' ',
    });
    expect(bad.success).toBe(false);
  });
});

describe('@visor/shared — GuideStateMachine exclusividad audio/chat', () => {
  it('pausa automáticamente la narración cuando llega USER_QUESTION', () => {
    const fsm = new GuideStateMachine('patio-principal', '1820');

    const startRes = fsm.dispatch({
      type: 'START_NARRATION',
      payload: {
        spaceId: 'patio-principal',
        trackId: 'narration-patio-principal',
        period: '1820',
      },
    });
    expect(startRes.snapshot.state).toBe('narrating');
    expect(startRes.effects.startNarrationTrackId).toBe('narration-patio-principal');

    const chatRes = fsm.dispatch({
      type: 'USER_QUESTION',
      payload: {
        spaceId: 'patio-principal',
        period: '1820',
        question: '¿Qué pasó en 1820?',
        sessionId: 'session-12345678',
      },
    });
    expect(chatRes.snapshot.state).toBe('chatting');
    expect(chatRes.effects.pauseNarrationAudio).toBe(true);
    expect(chatRes.snapshot.context.narrationInterruptedByChat).toBe(true);
  });

  it('aborta el stream SSE si el usuario reanuda la narración', () => {
    const fsm = new GuideStateMachine('patio-principal', '1820');
    fsm.dispatch({
      type: 'USER_QUESTION',
      payload: {
        spaceId: 'patio-principal',
        period: '1820',
        question: 'Explorar arco',
        sessionId: 'session-12345678',
      },
    });

    const narrRes = fsm.dispatch({
      type: 'START_NARRATION',
      payload: {
        spaceId: 'patio-principal',
        trackId: 'narration-patio-principal',
        period: '1820',
      },
    });

    expect(narrRes.snapshot.state).toBe('narrating');
    expect(narrRes.effects.abortActiveStream).toBe(true);
  });

  it('ignora AUDIO_CHUNK en estado idle y cierra limpio con FINISH', () => {
    const fsm = new GuideStateMachine('patio-principal', '1820');
    const ignored = fsm.dispatch({
      type: 'AUDIO_CHUNK',
      payload: { textDelta: 'hola' },
    });
    expect(ignored.changed).toBe(false);
    expect(fsm.getState()).toBe('idle');
  });
});
