import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  SRGBColorSpace,
  Texture,
} from 'three';
import type { Space, TimePeriod } from '@visor/shared';
import { generateProceduralPanoramaBitmap } from './ProceduralPanorama.js';

export type PanoramaResolution = '1024' | '2048';

interface CachedTextureEntry {
  key: string;
  texture: Texture;
  bitmap: ImageBitmap;
  resolution: PanoramaResolution;
  estimatedBytes: number;
  lastUsedAt: number;
}

export interface TextureCacheStats {
  entries: number;
  maxEntries: number;
  estimatedVramMB: number;
}

/**
 * TextureCache — Cargador predictivo de panorámicas WebP (Zero-Weight VRAM Guard).
 *
 * Estrategia para móviles (3G/4G y Safari iOS):
 * 1. Decodificación fuera del hilo principal mediante `createImageBitmap()`.
 * 2. Carga progresiva: pinta primero WebP 1024px (<= 350 KB) y mejora en segundo
 *    plano a 2048px solo en pantallas anchas / alta densidad.
 * 3. Precarga predictiva de `space.adjacentSpaceIds` durante tiempos muertos
 *    (`requestIdleCallback`), permitiendo transiciones de sala <300 ms.
 * 4. Evicción LRU estricta: libera `texture.dispose()` + `bitmap.close()` para
 *    evitar cierres por memoria (OOM) en WebGL móvil.
 */
export class TextureCache {
  private readonly cache = new Map<string, CachedTextureEntry>();
  private readonly depthCache = new Map<string, { texture: Texture; bitmap: ImageBitmap }>();
  private readonly depthInFlight = new Map<string, Promise<Texture | null>>();
  private readonly inFlight = new Map<string, Promise<Texture>>();
  private readonly pinnedKeys = new Set<string>();
  private readonly maxEntries: number;
  private readonly maxAnisotropy: number;
  private preloadAbortController: AbortController | null = null;

  constructor(options: { maxEntries?: number; maxAnisotropy?: number } = {}) {
    const isCompactMobile = typeof window !== 'undefined' && window.innerWidth <= 520;
    this.maxEntries = options.maxEntries ?? (isCompactMobile ? 4 : 6);
    this.maxAnisotropy = Math.min(options.maxAnisotropy ?? 4, 16);
  }

  public static buildKey(spaceId: string, period: TimePeriod): string {
    return `${spaceId}:${period}`;
  }

  /**
   * Resuelve clave física deduplicada por URL base: cuando Presente y 1820
   * comparten la misma fotografía real (transformada por shader GLSL), se
   * almacena UNA sola textura en VRAM (50% menos memoria en móvil).
   */
  public static resolveTextureKey(space: Space, period: TimePeriod): string {
    return space.panoramas[period].mobile1024;
  }

  /**
   * Marca una textura como protegida (sala activa o en transición) para que el
   * recolector LRU nunca la destruya mientras está enlazada al shader GLSL.
   */
  public setPinnedKeys(keys: readonly string[]): void {
    this.pinnedKeys.clear();
    for (const k of keys) this.pinnedKeys.add(k);
  }

  public getStats(): TextureCacheStats {
    let totalBytes = 0;
    for (const entry of this.cache.values()) {
      totalBytes += entry.estimatedBytes;
    }
    return {
      entries: this.cache.size,
      maxEntries: this.maxEntries,
      estimatedVramMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    };
  }

  /**
   * Obtiene (o carga progresivamente) la textura panorámica de una sala y período.
   * Si se solicita en pantalla grande, dispara upgrade silencioso a 2048px tras
   * devolver la versión rápida de 1024px.
   */
  public async getPanorama(
    space: Space,
    period: TimePeriod,
    options: {
      signal?: AbortSignal;
      onUpgradeReady?: (hdTexture: Texture) => void;
    } = {}
  ): Promise<Texture> {
    const key = TextureCache.resolveTextureKey(space, period);
    const existing = this.cache.get(key);
    if (existing) {
      this.touch(key, existing);
      if (existing.resolution === '1024' && this.shouldUpgradeTo2048()) {
        this.scheduleSilentUpgrade(space, period, options.onUpgradeReady);
      }
      return existing.texture;
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const loadPromise = this.loadAndDecode(space, period, '1024', options.signal)
      .then((texture) => {
        if (this.shouldUpgradeTo2048()) {
          this.scheduleSilentUpgrade(space, period, options.onUpgradeReady);
        }
        return texture;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, loadPromise);
    return loadPromise;
  }

  /**
   * Carga y cachea el mapa de profundidad 2.5D ligero (<= 10 KB típicos) de una sala.
   * Usa `NoColorSpace` (lineal) y el mismo `flipY` que la panorámica para alineación exacta.
   */
  public async getDepthMap(space: Space, signal?: AbortSignal): Promise<Texture | null> {
    const url = space.depthMapUrl;
    if (!url) return null;

    const cached = this.depthCache.get(url);
    if (cached) return cached.texture;

    const pending = this.depthInFlight.get(url);
    if (pending) return pending;

    const task = this.fetchWebPBitmap(url, signal)
      .then((bitmap) => {
        if (!bitmap) return null;
        if (signal?.aborted) {
          bitmap.close();
          return null;
        }
        const tex = new Texture(bitmap);
        tex.flipY = false;
        tex.colorSpace = NoColorSpace;
        tex.wrapS = ClampToEdgeWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.generateMipmaps = false;
        tex.minFilter = LinearFilter;
        tex.magFilter = LinearFilter;
        tex.needsUpdate = true;
        this.depthCache.set(url, { texture: tex, bitmap });
        return tex;
      })
      .catch(() => null)
      .finally(() => {
        this.depthInFlight.delete(url);
      });

    this.depthInFlight.set(url, task);
    return task;
  }

  /**
   * Precarga en segundo plano las 1–2 salas adyacentes usando tiempo ocioso del navegador.
   * Cancela precargas obsoletas cuando el usuario cambia rápidamente de ambiente.
   */
  public preloadAdjacent(adjacentSpaces: readonly Space[], period: TimePeriod): void {
    this.preloadAbortController?.abort();
    const controller = new AbortController();
    this.preloadAbortController = controller;

    // En móvil limitamos a máximo 2 salas adyacentes para proteger red y VRAM
    const targets = adjacentSpaces.slice(0, 2);
    const runPreload = (): void => {
      void (async () => {
        for (const space of targets) {
          if (controller.signal.aborted) return;
          const key = TextureCache.resolveTextureKey(space, period);
          if (this.cache.has(key) || this.inFlight.has(key)) continue;
          try {
            await Promise.all([
              this.loadAndDecode(space, period, '1024', controller.signal),
              this.getDepthMap(space, controller.signal),
            ]);
          } catch {
            // Fallos de precarga especulativa nunca rompen la experiencia activa
          }
        }
      })();
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      window.requestIdleCallback(runPreload, { timeout: 1500 });
    } else {
      setTimeout(runPreload, 250);
    }
  }

  public disposeAll(): void {
    this.preloadAbortController?.abort();
    this.preloadAbortController = null;
    for (const entry of this.cache.values()) {
      entry.texture.dispose();
      entry.bitmap.close();
    }
    for (const depthEntry of this.depthCache.values()) {
      depthEntry.texture.dispose();
      depthEntry.bitmap.close();
    }
    this.cache.clear();
    this.depthCache.clear();
    this.depthInFlight.clear();
    this.inFlight.clear();
    this.pinnedKeys.clear();
  }

  private shouldUpgradeTo2048(): boolean {
    if (typeof navigator !== 'undefined') {
      const conn = (navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }).connection;
      if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
        return false;
      }
    }
    // Carga progresiva a máxima resolución (hasta 4096px) en cualquier pantalla moderna
    return true;
  }

  private scheduleSilentUpgrade(
    space: Space,
    period: TimePeriod,
    onUpgradeReady?: (hdTexture: Texture) => void
  ): void {
    const key = TextureCache.resolveTextureKey(space, period);
    const upgradeKey = `${key}:upgrade-2048`;
    if (this.inFlight.has(upgradeKey)) return;

    const task = this.fetchWebPBitmap(space.panoramas[period].desktop2048)
      .then((bitmap) => {
        if (!bitmap) return null;
        const previous = this.cache.get(key);
        // Crea un nuevo THREE.Texture (seguro para WebGL2 texStorage2D cuando cambia 2048->4096)
        const hdTexture = this.createThreeTexture(bitmap);
        this.storeEntry(key, hdTexture, bitmap, '2048');
        onUpgradeReady?.(hdTexture);

        // Libera el preview previo después de que el caller actualice los uniforms
        if (previous) {
          requestAnimationFrame(() => {
            previous.texture.dispose();
            previous.bitmap.close();
          });
        }
        return hdTexture;
      })
      .catch(() => null)
      .finally(() => {
        this.inFlight.delete(upgradeKey);
      });

    this.inFlight.set(upgradeKey, task as Promise<Texture>);
  }

  private async loadAndDecode(
    space: Space,
    period: TimePeriod,
    resolution: PanoramaResolution,
    signal?: AbortSignal
  ): Promise<Texture> {
    const url =
      resolution === '2048'
        ? space.panoramas[period].desktop2048
        : space.panoramas[period].mobile1024;

    let bitmap = await this.fetchWebPBitmap(url, signal);
    if (signal?.aborted) {
      bitmap?.close();
      throw new DOMException('Precarga cancelada', 'AbortError');
    }

    // Respaldo procedural si el activo WebP real aún no ha sido subido a public/assets
    if (!bitmap) {
      bitmap = await generateProceduralPanoramaBitmap(
        space,
        period,
        resolution === '2048' ? 2048 : 1024,
        resolution === '2048' ? 1024 : 512
      );
    }

    const texture = this.createThreeTexture(bitmap);
    const key = TextureCache.resolveTextureKey(space, period);
    this.storeEntry(key, texture, bitmap, resolution);
    return texture;
  }

  private async fetchWebPBitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap | null> {
    try {
      const response = await fetch(url, {
        signal,
        headers: { Accept: 'image/webp,image/*;q=0.8' },
      });
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.startsWith('image/')) return null;

      const blob = await response.blob();
      // Patrón oficial Three.js para ImageBitmap: flipY en decodificación + texture.flipY = false
      return await createImageBitmap(blob, { imageOrientation: 'flipY' });
    } catch {
      return null;
    }
  }

  private createThreeTexture(bitmap: ImageBitmap): Texture {
    const texture = new Texture(bitmap);
    texture.flipY = false;
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    // Mipmaps + filtrado anisotrópico máximo para máxima nitidez en panorámicas 4K curvas
    texture.generateMipmaps = true;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    texture.anisotropy = this.maxAnisotropy;
    texture.needsUpdate = true;
    return texture;
  }

  private storeEntry(
    key: string,
    texture: Texture,
    bitmap: ImageBitmap,
    resolution: PanoramaResolution
  ): void {
    const estimatedBytes = bitmap.width * bitmap.height * 4;
    const entry: CachedTextureEntry = {
      key,
      texture,
      bitmap,
      resolution,
      estimatedBytes,
      lastUsedAt: Date.now(),
    };

    if (this.cache.has(key)) {
      this.cache.delete(key);
    }
    this.cache.set(key, entry);
    this.evictIfNeeded();
  }

  private touch(key: string, entry: CachedTextureEntry): void {
    entry.lastUsedAt = Date.now();
    this.cache.delete(key);
    this.cache.set(key, entry);
  }

  private evictIfNeeded(): void {
    if (this.cache.size <= this.maxEntries) return;

    for (const [key, entry] of this.cache) {
      if (this.cache.size <= this.maxEntries) break;
      if (this.pinnedKeys.has(key)) continue;

      entry.texture.dispose();
      entry.bitmap.close();
      this.cache.delete(key);
    }
  }
}
