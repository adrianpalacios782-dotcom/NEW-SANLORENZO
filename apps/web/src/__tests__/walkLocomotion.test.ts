import { describe, it, expect, vi } from 'vitest';
import { WalkLocomotionController } from '../core/WalkLocomotionController.js';

describe('@visor/web — WalkLocomotionController (Caminata continua sin cámara)', () => {
  it('acelera suave al mantener pulsado, emite pisadas y vuelve a reposo al soltar', () => {
    const onStep = vi.fn();
    const walk = new WalkLocomotionController({ onFootstepImpact: onStep });

    walk.setHoldDirection(1);
    let state = walk.getSnapshot();
    for (let i = 0; i < 45; i++) {
      state = walk.step(1 / 60);
    }

    expect(state.forwardDist).toBeGreaterThan(0.8);
    expect(state.fovDeltaDeg).toBeLessThan(-1);
    expect(state.isMoving).toBe(true);
    expect(onStep).toHaveBeenCalled();

    // Al soltar, la inercia frena orgánicamente hasta 0 FPS (isMoving === false)
    walk.setHoldDirection(0);
    for (let i = 0; i < 120; i++) {
      state = walk.step(1 / 60);
    }
    expect(state.isMoving).toBe(false);
    expect(Math.abs(state.bobY)).toBeLessThan(0.001);
    expect(Math.abs(state.rollRad)).toBeLessThan(0.001);
  });

  it('dispara cruce de umbral exactamente una vez al completar el recorrido de la sala', () => {
    const onThreshold = vi.fn();
    const walk = new WalkLocomotionController({
      maxDist: 3.0,
      cruiseSpeed: 3.0,
      onThresholdReached: onThreshold,
    });

    walk.setHoldDirection(1);
    for (let i = 0; i < 120; i++) {
      walk.step(1 / 60);
    }

    expect(onThreshold).toHaveBeenCalledTimes(1);
    expect(onThreshold).toHaveBeenCalledWith('forward');
    expect(walk.getSnapshot().progress01).toBe(1);

    // Tras resetear para la nueva sala vuelve limpio al inicio
    walk.resetForNewSpace();
    expect(walk.getSnapshot().forwardDist).toBe(0);
    expect(walk.getSnapshot().progress01).toBe(0);
  });

  it('avanza con impulsos discretos de acelerómetro (~3–4 pasos cruzan una sala completa)', () => {
    const onThreshold = vi.fn();
    const walk = new WalkLocomotionController({
      maxDist: 4.4,
      onThresholdReached: onThreshold,
    });

    for (let step = 0; step < 4; step++) {
      walk.addStepImpulse(1);
      for (let f = 0; f < 45; f++) {
        walk.step(1 / 60);
      }
    }

    expect(onThreshold).toHaveBeenCalledWith('forward');
  });
});
