/**
 * Generador de códigos QR ISO/IEC 18004 puro (Versiones 1–5, Byte Mode, ECC-L).
 * Sin dependencias externas ni peticiones a APIs de terceros: funciona 100% offline
 * en demostraciones municipales para compartir el enlace móvil por QR.
 */

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  eccCodewords: number;
  maxBytes: number;
  alignCoord: number | null;
}

const VERSIONS: readonly QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, eccCodewords: 7, maxBytes: 17, alignCoord: null },
  { version: 2, size: 25, dataCodewords: 34, eccCodewords: 10, maxBytes: 32, alignCoord: 18 },
  { version: 3, size: 29, dataCodewords: 55, eccCodewords: 15, maxBytes: 53, alignCoord: 22 },
  { version: 4, size: 33, dataCodewords: 80, eccCodewords: 20, maxBytes: 78, alignCoord: 26 },
  { version: 5, size: 37, dataCodewords: 108, eccCodewords: 26, maxBytes: 106, alignCoord: 30 },
];

// Tablas GF(256) con polinomio primitivo 0x11d (ISO/IEC 18004)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function computeReedSolomon(data: Uint8Array, eccLen: number): Uint8Array {
  let gen = new Uint8Array([1]);
  for (let i = 0; i < eccLen; i++) {
    const next = new Uint8Array(gen.length + 1);
    const factor = GF_EXP[i] ?? 1;
    for (let j = 0; j < gen.length; j++) {
      const g = gen[j] ?? 0;
      next[j] = (next[j] ?? 0) ^ g;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(g, factor);
    }
    gen = next;
  }

  const remainder = new Uint8Array(eccLen);
  for (const byte of data) {
    const lead = byte ^ (remainder[0] ?? 0);
    remainder.copyWithin(0, 1);
    remainder[eccLen - 1] = 0;
    if (lead !== 0) {
      for (let j = 0; j < eccLen; j++) {
        remainder[j] = (remainder[j] ?? 0) ^ gfMul(gen[j + 1] ?? 0, lead);
      }
    }
  }
  return remainder;
}

function encodeFormatInfo(mask: number): number {
  // ECC Level L = 01
  const data = (0b01 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >> bit) & 1) {
      rem ^= 0b10100110111 << (bit - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

export interface QrMatrix {
  size: number;
  modules: Uint8Array;
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSIONS.find((v) => bytes.length <= v.maxBytes) ?? VERSIONS[VERSIONS.length - 1]!;
  const payload = bytes.slice(0, spec.maxBytes);

  // 1. Flujo de bits: Modo Byte (0100) + longitud 8 bits + payload + terminador + padding
  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);

  const totalDataBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, totalDataBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | (bits[i * 8 + b] ?? 0);
    data[i] = byte;
  }

  let padIdx = bits.length / 8;
  let toggle = true;
  while (padIdx < spec.dataCodewords) {
    data[padIdx++] = toggle ? 0xec : 0x11;
    toggle = !toggle;
  }

  // 2. Código Reed-Solomon
  const ecc = computeReedSolomon(data, spec.eccCodewords);
  const codewords = new Uint8Array(data.length + ecc.length);
  codewords.set(data, 0);
  codewords.set(ecc, data.length);

  // 3. Construcción de matriz base (patrones de función)
  const size = spec.size;
  const modules = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  const setFunc = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r * size + c] = dark ? 1 : 0;
    isFunc[r * size + c] = 1;
  };

  const drawFinder = (top: number, left: number): void => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(top + dr, left + dc, inOuter && (onBorder || inCore));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Patrones de sincronización (timing)
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Patrón de alineamiento (Versiones 2..5)
  if (spec.alignCoord !== null) {
    const a = spec.alignCoord;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(a + dr, a + dc, dist !== 1);
      }
    }
  }

  // Módulo oscuro fijo + reserva de bits de formato
  setFunc(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      isFunc[8 * size + i] = 1;
      isFunc[i * size + 8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunc[8 * size + (size - 1 - i)] = 1;
    isFunc[(size - 1 - i) * size + 8] = 1;
  }

  // 4. Colocación en zigzag de codewords (con máscara 0: (r + c) % 2 === 0)
  const maskId = 0;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        const idx = row * size + c;
        if (isFunc[idx]) continue;

        let bit = 0;
        if (bitIdx < totalBits) {
          const cw = codewords[bitIdx >> 3] ?? 0;
          bit = (cw >> (7 - (bitIdx & 7))) & 1;
          bitIdx += 1;
        }
        const masked = (row + c) % 2 === 0 ? bit ^ 1 : bit;
        modules[idx] = masked;
      }
    }
    upward = !upward;
  }

  // 5. Escritura de los 15 bits de formato (ambas copias ISO)
  const fmt = encodeFormatInfo(maskId);
  for (let i = 0; i <= 5; i++) modules[8 * size + i] = (fmt >> (14 - i)) & 1;
  modules[8 * size + 7] = (fmt >> 8) & 1;
  modules[8 * size + 8] = (fmt >> 7) & 1;
  modules[7 * size + 8] = (fmt >> 6) & 1;
  for (let i = 9; i < 15; i++) modules[(14 - i) * size + 8] = (fmt >> (14 - i)) & 1;

  for (let i = 0; i < 8; i++) modules[8 * size + (size - 1 - i)] = (fmt >> i) & 1;
  for (let i = 0; i < 7; i++) modules[(size - 1 - i) * size + 8] = (fmt >> (14 - i)) & 1;

  return { size, modules };
}

export function renderQrToSvg(text: string, darkColor = '#0E0E10', lightColor = '#FAF6F0'): string {
  const { size, modules } = generateQrMatrix(text);
  const quiet = 4; // Margen silencioso estándar ISO/IEC 18004 (4 módulos) para lectura instantánea en cámara móvil
  const full = size + quiet * 2;
  const rects: string[] = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c]) {
        rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" role="img" aria-label="Código QR para abrir el visor en móvil" shape-rendering="crispEdges"><rect width="${full}" height="${full}" rx="2" fill="${lightColor}"/><path d="${rects.join('')}" fill="${darkColor}"/></svg>`;
}
