import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type * as THREE from 'three';
import { RenderLoop } from '../core/RenderLoop.js';

describe('@visor/web — RenderLoop (Patrón On-Demand / 0 FPS en reposo)', () => {
  const rafQueue: Array<FrameRequestCallback> = [];
  let nextId = 1;

  beforeEach(() => {
    rafQueue.length = 0;
    nextId = 1;

    vi.stubGlobal('document', {
      hidden: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return nextId++;
    });

    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('no agenda ningún RAF en reposo y renderiza exactamente 1 frame por markDirty', () => {
    const renderSpy = vi.fn();
    const mockRenderer = {
      render: renderSpy,
      xr: { isPresenting: false },
      setAnimationLoop: vi.fn(),
    } as unknown as THREE.WebGLRenderer;

    const loop = new RenderLoop({
      renderer: mockRenderer,
      scene: {} as THREE.Scene,
      camera: {} as THREE.PerspectiveCamera,
    });

    // En reposo inicial: 0 RAFs, 0 draw calls
    expect(rafQueue).toHaveLength(0);
    expect(renderSpy).toHaveBeenCalledTimes(0);

    // Múltiples eventos de puntero en el mismo tick se consolidan en 1 solo frame
    loop.markDirty('pointer');
    loop.markDirty('pointer');
    loop.markDirty('gaze-focus');
    expect(rafQueue).toHaveLength(1);

    // Ejecuta ese único frame y vuelve inmediatamente a reposo (0 RAFs nuevos)
    const cb = rafQueue.shift();
    cb?.(100);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(rafQueue).toHaveLength(0);

    loop.dispose();
  });

  it('ejecuta transiciones GLSL acotadas (<300 ms) y vuelve a 0 FPS al terminar', () => {
    const renderSpy = vi.fn();
    const mockRenderer = {
      render: renderSpy,
      xr: { isPresenting: false },
      setAnimationLoop: vi.fn(),
    } as unknown as THREE.WebGLRenderer;

    const loop = new RenderLoop({
      renderer: mockRenderer,
      scene: {} as THREE.Scene,
      camera: {} as THREE.PerspectiveCamera,
    });

    let lastProgress = 0;
    const onComplete = vi.fn();
    const now = performance.now();
    loop.startTransition(
      'room-crossfade',
      260,
      (p) => {
        lastProgress = p;
      },
      onComplete
    );

    expect(rafQueue).toHaveLength(1);
    // Frame intermedio -> mantiene transición activa
    rafQueue.shift()?.(now + 130);
    expect(lastProgress).toBeGreaterThan(0);
    expect(lastProgress).toBeLessThan(1);
    expect(rafQueue).toHaveLength(1);

    // Frame final (>=260 ms) -> completa y detiene el bucle (0 FPS)
    rafQueue.shift()?.(now + 280);
    expect(lastProgress).toBe(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(rafQueue).toHaveLength(0);

    loop.dispose();
  });
});
