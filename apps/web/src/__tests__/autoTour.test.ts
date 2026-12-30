import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CASA_MOTO_MENDEZ_TOUR, type Space } from '@visor/shared';
import { AutoTourController, type PresentationSnapshot } from '../core/AutoTourController.js';

describe('@visor/web — AutoTourController (Director Interactivo en 3 Actos)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('enfoca pieza estrella, activa pulso 1820, pausa/reanuda y navega capítulos', async () => {
    const spaces = CASA_MOTO_MENDEZ_TOUR.spaces;
    let activeSpace: Space = spaces[0]!;
    const state: {
      snap: PresentationSnapshot | null;
      finishNarration: (() => void) | null;
    } = { snap: null, finishNarration: null };
    const focusHotspot = vi.fn();
    const startSlowPan = vi.fn();
    const setEraPeriod = vi.fn();
    const onCompleteTour = vi.fn();

    const controller = new AutoTourController({
      getSpaces: () => spaces,
      getCurrentSpace: () => activeSpace,
      focusHotspot,
      startSlowPan,
      cancelCameraMotion: vi.fn(),
      setEraPeriod,
      startSpaceNarration: (cb) => {
        state.finishNarration = cb;
      },
      stopNarration: vi.fn(),
      navigateToSpace: async (id) => {
        activeSpace = spaces.find((s) => s.id === id) ?? activeSpace;
      },
      onSnapshot: (snap) => {
        state.snap = snap;
      },
      onCompleteTour,
    });

    // Acto 1: Inicia en sala 1 enfocando el hotspot estrella con foto
    controller.start();
    expect(controller.getStatus()).toBe('playing');
    expect(focusHotspot).toHaveBeenCalledTimes(1);
    expect(state.snap?.spotlightHotspot?.imageUrl).toBeTruthy();

    // Acto 2: A los 3.8s dispara pulso automático a 1820 + paneo
    vi.advanceTimersByTime(3900);
    expect(setEraPeriod).toHaveBeenCalledWith('1820');
    expect(startSlowPan).toHaveBeenCalledTimes(1);

    // Pausa por exploración libre sin destruir el tour
    controller.pause('Exploración libre');
    expect(controller.getStatus()).toBe('paused');
    expect(controller.isActive()).toBe(true);

    // Modo preguntar a Mariana sin salir del tour
    controller.enterAskMode();
    expect(controller.getStatus()).toBe('asking');

    // Reanuda y salta al capítulo siguiente
    controller.resume();
    expect(controller.getStatus()).toBe('playing');
    await controller.nextChapter();
    expect(activeSpace.id).toBe(spaces[1]!.id);

    // En la última sala, al concluir narración dispara onCompleteTour
    await controller.jumpToSpace(spaces[spaces.length - 1]!.id);
    vi.advanceTimersByTime(400);
    state.finishNarration?.();
    expect(controller.getStatus()).toBe('completed');
    vi.advanceTimersByTime(1900);
    expect(onCompleteTour).toHaveBeenCalledTimes(1);
    expect(controller.getStatus()).toBe('inactive');
  });
});
