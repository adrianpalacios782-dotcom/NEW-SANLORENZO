#!/usr/bin/env python3
"""
Generador offline de Mapas de Profundidad 2.5D (Depth Anything V2 Small ONNX).

- Procesa las 6 panorámicas reales de Casa del Moto Méndez con ventanas solapadas
  (sliding-window panoramic stitching) para evitar distorsión de relación de aspecto.
- Alinea escala y desplazamiento en cada solapamiento, aplica suavizado preservando
  bordes (ideal para Relief Parallax GLSL sin desgarros) y exporta WebP ligeros
  (<= 60 KB por sala) en `apps/web/public/assets/depth/`.

Uso:
  python scripts/generate-depth-maps.py
"""
from __future__ import annotations

import os
import sys
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PANO_DIR = ROOT / "apps" / "web" / "public" / "assets" / "panoramas"
DEPTH_DIR = ROOT / "apps" / "web" / "public" / "assets" / "depth"
CACHE_DIR = Path(os.environ.get("TEMP", str(ROOT / ".cache"))) / "visor-depth-models"

MODEL_CANDIDATES = [
    (
        "depth-anything-v2-small-q8.onnx",
        "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx",
    ),
    (
        "depth-anything-v2-small-fp16.onnx",
        "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_fp16.onnx",
    ),
    (
        "depth-anything-v2-small.onnx",
        "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model.onnx",
    ),
]

SPACES = [
    ("fachada-principal-2048.webp", "fachada-principal-depth.webp"),
    ("galeria-reliquias-2048.webp", "galeria-reliquias-depth.webp"),
    ("dormitorio-historico-2048.webp", "dormitorio-historico-depth.webp"),
    ("balcon-mirador-2048.webp", "balcon-mirador-depth.webp"),
    ("patio-mural-2048.webp", "patio-mural-depth.webp"),
    ("jardin-pozo-2048.webp", "jardin-pozo-depth.webp"),
]

IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def ensure_model() -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    for filename, url in MODEL_CANDIDATES:
        target = CACHE_DIR / filename
        if target.exists() and target.stat().st_size > 1_000_000:
            print(f"[depth] Usando modelo en caché: {target}")
            return target
    for filename, url in MODEL_CANDIDATES:
        target = CACHE_DIR / filename
        print(f"[depth] Descargando {url} ...")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "VisorDeBolsillo/1.0"})
            with urllib.request.urlopen(req, timeout=90) as resp, open(target, "wb") as out:
                while True:
                    chunk = resp.read(1024 * 256)
                    if not chunk:
                        break
                    out.write(chunk)
            if target.stat().st_size > 1_000_000:
                print(f"[depth] Descargado ({target.stat().st_size / (1024*1024):.1f} MB)")
                return target
            target.unlink(missing_ok=True)
        except Exception as exc:
            print(f"[depth] Falló {filename}: {exc}", file=sys.stderr)
            target.unlink(missing_ok=True)
    raise RuntimeError("No se pudo descargar ningún modelo Depth Anything V2 ONNX.")


def infer_tile(session: ort.InferenceSession, rgb_tile: np.ndarray, size: int = 518) -> np.ndarray:
    orig_h, orig_w = rgb_tile.shape[:2]
    resized = cv2.resize(rgb_tile, (size, size), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
    norm = (resized - IMAGENET_MEAN) / IMAGENET_STD
    inp = np.transpose(norm, (2, 0, 1))[None, ...].astype(np.float32)

    input_meta = session.get_inputs()[0]
    if input_meta.type == "tensor(float16)":
        inp = inp.astype(np.float16)

    out = session.run(None, {input_meta.name: inp})[0]
    depth = np.squeeze(out).astype(np.float32)
    return cv2.resize(depth, (orig_w, orig_h), interpolation=cv2.INTER_CUBIC)


def infer_panoramic_depth(session: ort.InferenceSession, rgb: np.ndarray) -> np.ndarray:
    h, w = rgb.shape[:2]
    aspect = w / max(1, h)

    if aspect <= 1.9:
        raw = infer_tile(session, rgb, size=518)
    else:
        # Ventanas cuadradas/4:3 solapadas (45% solapamiento) para mantener proporción natural
        tile_w = min(w, int(round(h * 1.45)))
        stride = max(1, int(round(tile_w * 0.55)))
        starts = list(range(0, max(1, w - tile_w), stride))
        if not starts or starts[-1] + tile_w < w:
            starts.append(max(0, w - tile_w))

        accum = np.zeros((h, w), dtype=np.float32)
        weights = np.zeros((h, w), dtype=np.float32)

        prev_global: np.ndarray | None = None
        for idx, x0 in enumerate(starts):
            x1 = min(w, x0 + tile_w)
            tile_depth = infer_tile(session, rgb[:, x0:x1], size=518)

            # Alinea linealmente escala y offset con el acumulador previo en la zona solapada
            if idx > 0 and prev_global is not None:
                overlap_mask = weights[:, x0:x1] > 0.05
                if np.count_nonzero(overlap_mask) > 200:
                    ref_vals = (accum[:, x0:x1][overlap_mask] / weights[:, x0:x1][overlap_mask])
                    cur_vals = tile_depth[overlap_mask]
                    a, b = np.polyfit(cur_vals, ref_vals, 1)
                    if np.isfinite(a) and np.isfinite(b) and 0.2 < a < 5.0:
                        tile_depth = tile_depth * float(a) + float(b)

            # Máscara suave tipo coseno en los bordes internos para costura invisible
            tw = x1 - x0
            ramp = np.ones(tw, dtype=np.float32)
            feather = max(8, tw // 5)
            if idx > 0:
                ramp[:feather] = 0.5 * (1 - np.cos(np.linspace(0, np.pi, feather, dtype=np.float32)))
            if idx < len(starts) - 1:
                ramp[-feather:] = 0.5 * (1 + np.cos(np.linspace(0, np.pi, feather, dtype=np.float32)))

            w_2d = ramp[None, :]
            accum[:, x0:x1] += tile_depth * w_2d
            weights[:, x0:x1] += w_2d
            prev_global = accum / np.maximum(weights, 1e-4)

        raw = accum / np.maximum(weights, 1e-4)

    # Normalización robusta por percentiles (evita picos extremos y aprovecha todo el rango 0..255)
    lo = float(np.percentile(raw, 2))
    hi = float(np.percentile(raw, 98.5))
    norm = np.clip((raw - lo) / max(1e-5, hi - lo), 0.0, 1.0)

    # Reduce a ancho objetivo 640px manteniendo relación de aspecto + suavizado suave anti-artefactos
    target_w = 640
    target_h = max(144, int(round(target_w / max(0.5, aspect))))
    small = cv2.resize(norm, (target_w, target_h), interpolation=cv2.INTER_AREA)

    # Bilateral + ligero blur gaussiano: mantiene separación limpia entre columnas/muros sin rasgar bordes
    u8 = np.clip(small * 255.0, 0, 255).astype(np.uint8)
    smooth = cv2.bilateralFilter(u8, d=9, sigmaColor=28, sigmaSpace=14)
    smooth = cv2.GaussianBlur(smooth, (5, 5), 1.2)
    return smooth


def main() -> None:
    model_path = ensure_model()
    sess_opts = ort.SessionOptions()
    sess_opts.intra_op_num_threads = max(2, (os.cpu_count() or 4) // 2)
    session = ort.InferenceSession(str(model_path), sess_opts, providers=["CPUExecutionProvider"])

    DEPTH_DIR.mkdir(parents=True, exist_ok=True)
    for src_name, dst_name in SPACES:
        src_path = PANO_DIR / src_name
        if not src_path.exists():
            raise FileNotFoundError(f"No existe la panorámica origen: {src_path}")

        rgb = np.array(Image.open(src_path).convert("RGB"))
        depth_u8 = infer_panoramic_depth(session, rgb)

        dst_path = DEPTH_DIR / dst_name
        # Guardamos en escala de grises WebP de alta calidad y peso diminuto (<= 40 KB típico)
        Image.fromarray(depth_u8, mode="L").save(dst_path, format="WEBP", quality=82, method=6)
        kb = dst_path.stat().st_size / 1024
        print(f"[depth] {dst_name}: {depth_u8.shape[1]}x{depth_u8.shape[0]} · {kb:.1f} KB")


if __name__ == "__main__":
    main()
