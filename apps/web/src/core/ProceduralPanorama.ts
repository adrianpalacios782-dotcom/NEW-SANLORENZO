import type { PanoramaVariant, Space, TimePeriod } from '@visor/shared';

/**
 * Generador equirectangular procedural de respaldo (1024x512).
 * Permite probar y navegar las 7 salas en 360° (Presente y Antigravedad 1820)
 * de forma inmediata mientras los fotógrafos suben los archivos WebP definitivos
 * a `apps/web/public/assets/panoramas/`.
 */
export async function generateProceduralPanoramaBitmap(
  space: Space,
  period: TimePeriod,
  width = 1024,
  height = 512
): Promise<ImageBitmap> {
  const variant: PanoramaVariant = space.panoramas[period];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar contexto 2D para panorámica procedural.');
  }

  const is1820 = period === '1820';

  // 1. Cielo + horizonte arquitectónico del valle de San Lorenzo
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.56);
  skyGrad.addColorStop(0, variant.skyHex);
  skyGrad.addColorStop(0.65, is1820 ? '#C99E67' : '#A9BCCC');
  skyGrad.addColorStop(1, is1820 ? '#E8C58E' : '#DFD3C2');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height * 0.56);

  // 2. Pavimento de patio colonial (piedra y tierra apisonada)
  const floorGrad = ctx.createLinearGradient(0, height * 0.54, 0, height);
  floorGrad.addColorStop(0, is1820 ? '#5C442E' : '#6D5D4E');
  floorGrad.addColorStop(0.45, variant.dominantHex);
  floorGrad.addColorStop(1, '#120E0B');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, height * 0.54, width, height * 0.46);

  // 3. Arquería perimetral colonial repetida 360°
  const archCount = 10;
  const archW = width / archCount;
  const wallTop = height * 0.24;
  const wallBottom = height * 0.62;

  ctx.fillStyle = is1820 ? '#6A523B' : '#857360';
  ctx.fillRect(0, wallTop, width, wallBottom - wallTop);

  // Alero de teja muslera superior
  ctx.fillStyle = is1820 ? '#5E2F1E' : '#733D29';
  ctx.fillRect(0, wallTop - 16, width, 18);

  for (let i = 0; i < archCount; i++) {
    const x = i * archW;
    const cx = x + archW * 0.5;

    // Hueco de galería en sombra
    ctx.fillStyle = is1820 ? '#241810' : '#2C251F';
    ctx.beginPath();
    ctx.arc(cx, wallTop + 56, archW * 0.34, Math.PI, 0);
    ctx.lineTo(cx + archW * 0.34, wallBottom);
    ctx.lineTo(cx - archW * 0.34, wallBottom);
    ctx.closePath();
    ctx.fill();

    // Moldura de arco en cantería
    ctx.strokeStyle = is1820 ? '#D4A45B' : '#B9A791';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, wallTop + 56, archW * 0.35, Math.PI, 0);
    ctx.stroke();

    // Pilares de piedra
    ctx.fillStyle = is1820 ? '#937859' : '#B2A391';
    ctx.fillRect(x + archW * 0.08, wallTop + 54, archW * 0.14, wallBottom - (wallTop + 54));

    // Balcón / baranda superior
    ctx.strokeStyle = is1820 ? '#4B3220' : '#4E3F31';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 8, wallTop + 6, archW - 16, 22);
  }

  // 4. Fuente central y foco arquitectónico (centro de vista frontal = x = width/2)
  const centerX = width * 0.5;
  const fountainY = height * 0.63;

  ctx.fillStyle = is1820 ? '#8C7559' : '#968B7D';
  ctx.beginPath();
  ctx.ellipse(centerX, fountainY + 26, 62, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(centerX - 10, fountainY - 38, 20, 62);
  ctx.beginPath();
  ctx.ellipse(centerX, fountainY - 36, 30, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // 5. Efectos visuales específicos del Modo Antigravedad 1820
  if (is1820) {
    // Clave / Fragmento de Cantería Flotante sobre el arco frontal
    ctx.save();
    ctx.translate(centerX, height * 0.37);
    ctx.strokeStyle = 'rgba(224, 172, 88, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#A88E6E';
    ctx.fillRect(-38, -20, 76, 34);
    ctx.strokeStyle = '#E6B769';
    ctx.strokeRect(-38, -20, 76, 34);
    ctx.restore();

    // Esferas de agua levitando, faroles cálidos, fragmentos y polvo dorado temporal
    const seed = space.order * 97;
    for (let i = 0; i < 42; i++) {
      const px = ((i * 137 + seed) % width);
      const py = height * 0.16 + ((i * 73 + seed) % (height * 0.55));
      const radius = 2 + (i % 5);

      if (i % 6 === 0) {
        // Esfera de agua luminosa
        const g = ctx.createRadialGradient(px - 2, py - 2, 1, px, py, radius * 2.2);
        g.addColorStop(0, 'rgba(255,255,255,0.92)');
        g.addColorStop(0.5, 'rgba(182,220,245,0.45)');
        g.addColorStop(1, 'rgba(182,220,245,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, radius * 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (i % 9 === 0) {
        // Piedra tallada flotante
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate((i * 0.4) % Math.PI);
        ctx.fillStyle = '#9C7E5E';
        ctx.fillRect(-10, -7, 20, 14);
        ctx.strokeStyle = 'rgba(224, 172, 88, 0.55)';
        ctx.strokeRect(-10, -7, 20, 14);
        ctx.restore();
      } else {
        // Partícula dorada temporal
        ctx.fillStyle = 'rgba(232, 184, 96, 0.72)';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, radius * 0.45), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Chorro normal de agua en la fuente (Presente)
    ctx.strokeStyle = 'rgba(220, 238, 250, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(centerX, fountainY - 40);
    ctx.quadraticCurveTo(centerX - 18, fountainY - 56, centerX - 24, fountainY - 12);
    ctx.moveTo(centerX, fountainY - 40);
    ctx.quadraticCurveTo(centerX + 18, fountainY - 56, centerX + 24, fountainY - 12);
    ctx.stroke();
  }

  return createImageBitmap(canvas, { imageOrientation: 'flipY' });
}
