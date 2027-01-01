#!/usr/bin/env node
/**
 * Validador automático de presupuesto de activos (Zero-Weight Asset Guard).
 * Reglas:
 * - Solo nombres ASCII en kebab-case (sin tildes, espacios ni mayúsculas).
 * - Panorámica móvil (<= 350 KB), desktop (<= 1.0 MB), hotspot (<= 120 KB),
 *   audio (<= 700 KB), avatar Meshopt GLB (<= 3.0 MB).
 */
import { readdir, stat } from 'node:fs/promises';
import { join, relative, extname, basename } from 'node:path';

const ASSETS_ROOT = join(process.cwd(), 'apps', 'web', 'public', 'assets');
const ASCII_KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)+$/;

const KB = 1024;
const MB = 1024 * KB;

const BUDGETS = {
  panoramasMobile: 350 * KB,
  panoramasDesktop: 1 * MB,
  depth: 80 * KB,
  cinema: 260 * KB,
  hotspots: 120 * KB,
  audio: 700 * KB,
  models: 3 * MB,
};

const ALLOWED_EXTENSIONS = new Set(['.webp', '.mp3', '.opus', '.glb']);

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

function resolveBudget(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  if (normalized.startsWith('models/')) return { label: 'Avatar 3D GLB', limit: BUDGETS.models };
  if (normalized.startsWith('depth/')) return { label: 'Mapa Profundidad 2.5D', limit: BUDGETS.depth };
  if (normalized.startsWith('audio/')) return { label: 'Audio Narración', limit: BUDGETS.audio };
  if (normalized.startsWith('images/cinema/')) {
    return { label: 'Escena Cinemática 1817', limit: BUDGETS.cinema };
  }
  if (normalized.startsWith('images/hotspots/')) {
    return { label: 'Foto Hotspot', limit: BUDGETS.hotspots };
  }
  if (normalized.includes('-2048.') || normalized.includes('-hd.')) {
    return { label: 'Panorámica Desktop', limit: BUDGETS.panoramasDesktop };
  }
  return { label: 'Panorámica Móvil', limit: BUDGETS.panoramasMobile };
}

async function main() {
  const files = await walk(ASSETS_ROOT);
  const violations = [];

  for (const file of files) {
    const rel = relative(ASSETS_ROOT, file);
    const name = basename(file);
    if (name === '.gitkeep') continue;
    const ext = extname(name).toLowerCase();

    if (!ASCII_KEBAB_RE.test(name)) {
      violations.push(`[NOMBRE INVÁLIDO] ${rel} -> debe ser ASCII kebab-case puro`);
    }

    if (!ALLOWED_EXTENSIONS.has(ext)) {
      violations.push(
        `[FORMATO NO PERMITIDO] ${rel} -> permitidos: ${[...ALLOWED_EXTENSIONS].join(', ')}`
      );
    }

    const info = await stat(file);
    const budget = resolveBudget(rel);
    if (info.size > budget.limit) {
      const kb = (info.size / KB).toFixed(1);
      const maxKb = (budget.limit / KB).toFixed(1);
      violations.push(
        `[PRESUPUESTO EXCEDIDO] ${rel} (${budget.label}): ${kb} KB > ${maxKb} KB`
      );
    }
  }

  if (violations.length > 0) {
    console.error('Fallo check:assets (Sistema Antigravedad):');
    for (const v of violations) console.error(`  - ${v}`);
    process.exit(1);
  }

  console.log(`check:assets OK — ${files.length} archivo(s) verificados dentro de presupuesto.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
