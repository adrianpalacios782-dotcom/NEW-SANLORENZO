import { describe, it, expect, vi } from 'vitest';
import { StepWalkDetector } from '../core/StepWalkDetector.js';

describe('@visor/web — StepWalkDetector (Caminata por acelerómetro)', () => {
  it('detecta pasos reales con gravedad filtrando ruido y respetando cooldown', () => {
    const onStep = vi.fn();
    const detector = new StepWalkDetector({ threshold: 1.5, cooldownMs: 480, onStep });

    // Inicialización en reposo (gravedad ~9.81 m/s²)
    expect(detector.processAcceleration(0, 9.81, 0, 100)).toBe(false);
    // Micro-vibración de la mano -> no dispara paso
    expect(detector.processAcceleration(0.2, 10.3, 0.1, 200)).toBe(false);

    // Paso real 1 (pico > umbral)
    expect(detector.processAcceleration(0.5, 12.6, 0.3, 600)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(1);

    // Rebote inmediato dentro de 480 ms -> ignorado
    expect(detector.processAcceleration(0.4, 12.8, 0.2, 850)).toBe(false);
    expect(onStep).toHaveBeenCalledTimes(1);

    // Vuelve a gravedad base y da Paso real 2 tras cooldown
    detector.processAcceleration(0, 9.8, 0, 1000);
    expect(detector.processAcceleration(0.3, 12.7, 0.4, 1200)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(2);
    expect(detector.getStepCount()).toBe(2);
  });

  it('detecta caminata suave en interiores a 60 Hz con aceleración lineal (sin gravedad)', () => {
    const onStep = vi.fn();
    const levels: number[] = [];
    const detector = new StepWalkDetector({
      onStep,
      onMotionLevel: (lvl) => levels.push(lvl),
    });

    // Reposo
    expect(detector.processLinearAcceleration(0.05, 0.08, 0.03, 0)).toBe(false);
    // Paso suave sosteniendo el teléfono (~1.15 m/s² sostenido 2 muestras)
    detector.processLinearAcceleration(0.2, 1.05, 0.2, 100);
    expect(detector.processLinearAcceleration(0.2, 1.2, 0.25, 116)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(levels.length).toBeGreaterThan(0);

    // Segundo paso tras cooldown (>420 ms)
    detector.processLinearAcceleration(0.05, 0.1, 0.05, 350);
    detector.processLinearAcceleration(0.15, 1.05, 0.2, 600);
    expect(detector.processLinearAcceleration(0.2, 1.25, 0.2, 616)).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(2);
  });
});
