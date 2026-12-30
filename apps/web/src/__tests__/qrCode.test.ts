import { describe, it, expect } from 'vitest';
import { generateQrMatrix, renderQrToSvg } from '../core/QrCode.js';

describe('@visor/web — QrCode offline ISO/IEC 18004', () => {
  it('genera matriz válida con patrones buscadores 7x7 y SVG limpio', () => {
    const matrix = generateQrMatrix('http://192.168.0.15:5173/');
    expect(matrix.size).toBe(25); // Version 2 (25x25) para 25 bytes
    // Esquina superior izquierda del finder (0,0) y núcleo (3,3) deben estar oscuros
    expect(matrix.modules[0]).toBe(1);
    expect(matrix.modules[3 * matrix.size + 3]).toBe(1);
    // Módulo oscuro fijo ISO en (size - 8, 8)
    expect(matrix.modules[(matrix.size - 8) * matrix.size + 8]).toBe(1);

    const svg = renderQrToSvg('http://192.168.0.15:5173/');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox="0 0 33 33"');
  });
});
