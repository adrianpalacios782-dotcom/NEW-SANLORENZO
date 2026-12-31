import { describe, it, expect, vi } from 'vitest';
import { StepWalkDetector } from '../core/StepWalkDetector.js';

describe('@visor/web — StepWalkDetector (Caminata por acelerómetro)', () => {
  it('detecta pasos reales filtrando ruido y respetando cooldown de 480 ms', () => {
    const onStep = vi.fn();
    const detector = new StepWalkDetector({ threshold: 1.8, cooldownMs: 480, onStep });

    // Inicialización en reposo (gravedad ~9.81 m/s²)
    expect(detector.processAcceleration(0, 9.81, 0, 100)).toBe(false);
    // Micro-vibración de la mano -> no dispara paso
    expect(detector.processAcceleration(0.2, 10.4, 0.1, 200)).toBe(false);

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
});
