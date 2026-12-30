import type {
  HistoryEntry,
  SessionRecord,
  SourceCitation,
  TimePeriod,
} from '@visor/shared';

/**
 * Contrato asíncrono desacoplado para almacenamiento de sesiones.
 * Permite iniciar en memoria/LRU y migrar a Redis (ioredis / Upstash)
 * en producción sin cambiar ninguna ruta ni orquestador.
 */
export interface ISessionStore {
  get(sessionId: string): Promise<SessionRecord | null>;
  getOrCreate(sessionId: string, tourId: string): Promise<SessionRecord>;
  appendHistory(
    sessionId: string,
    tourId: string,
    entry: HistoryEntry
  ): Promise<SessionRecord>;
  markSpaceVisited(sessionId: string, tourId: string, spaceId: string): Promise<SessionRecord>;
  delete(sessionId: string): Promise<void>;
  size(): number;
  dispose(): void;
}

export interface LruSessionStoreOptions {
  maxEntries: number;
  ttlMs: number;
  maxHistoryPerSession?: number;
  cleanupIntervalMs?: number;
}

/**
 * Implementación O(1) basada en Map (orden de inserción = recencia LRU) + TTL.
 */
export class InMemoryLruSessionStore implements ISessionStore {
  private readonly entries = new Map<string, SessionRecord>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly maxHistoryPerSession: number;
  private readonly cleanupTimer: NodeJS.Timeout | null;

  constructor(options: LruSessionStoreOptions) {
    this.maxEntries = options.maxEntries;
    this.ttlMs = options.ttlMs;
    this.maxHistoryPerSession = options.maxHistoryPerSession ?? 14;

    const interval = options.cleanupIntervalMs ?? Math.min(options.ttlMs, 5 * 60 * 1000);
    this.cleanupTimer = setInterval(() => this.pruneExpired(), interval);
    this.cleanupTimer.unref();
  }

  public async get(sessionId: string): Promise<SessionRecord | null> {
    const existing = this.entries.get(sessionId);
    if (!existing) return null;

    const now = Date.now();
    if (now - existing.lastAccessedAt > this.ttlMs) {
      this.entries.delete(sessionId);
      return null;
    }

    // Refresca recencia LRU (delete + set coloca al final del Map)
    const refreshed: SessionRecord = { ...existing, lastAccessedAt: now };
    this.entries.delete(sessionId);
    this.entries.set(sessionId, refreshed);
    return refreshed;
  }

  public async getOrCreate(sessionId: string, tourId: string): Promise<SessionRecord> {
    const existing = await this.get(sessionId);
    if (existing) return existing;

    const now = Date.now();
    const record: SessionRecord = {
      sessionId,
      tourId,
      visitedSpaceIds: [],
      history: [],
      createdAt: now,
      lastAccessedAt: now,
    };
    this.setLru(sessionId, record);
    return record;
  }

  public async appendHistory(
    sessionId: string,
    tourId: string,
    entry: HistoryEntry
  ): Promise<SessionRecord> {
    const record = await this.getOrCreate(sessionId, tourId);
    const nextHistory = [...record.history, entry].slice(-this.maxHistoryPerSession);
    const nextVisited = record.visitedSpaceIds.includes(entry.spaceId)
      ? record.visitedSpaceIds
      : [...record.visitedSpaceIds, entry.spaceId];

    const updated: SessionRecord = {
      ...record,
      visitedSpaceIds: nextVisited,
      history: nextHistory,
      lastAccessedAt: Date.now(),
    };
    this.setLru(sessionId, updated);
    return updated;
  }

  public async markSpaceVisited(
    sessionId: string,
    tourId: string,
    spaceId: string
  ): Promise<SessionRecord> {
    const record = await this.getOrCreate(sessionId, tourId);
    if (record.visitedSpaceIds.includes(spaceId)) {
      return record;
    }
    const updated: SessionRecord = {
      ...record,
      visitedSpaceIds: [...record.visitedSpaceIds, spaceId],
      lastAccessedAt: Date.now(),
    };
    this.setLru(sessionId, updated);
    return updated;
  }

  public async delete(sessionId: string): Promise<void> {
    this.entries.delete(sessionId);
  }

  public size(): number {
    return this.entries.size;
  }

  public dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
    this.entries.clear();
  }

  private setLru(key: string, value: SessionRecord): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, value);
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [key, record] of this.entries) {
      if (now - record.lastAccessedAt > this.ttlMs) {
        this.entries.delete(key);
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Caché LRU para preguntas frecuentes / Quick Chips (ahorra >50% tokens)     */
/* -------------------------------------------------------------------------- */

export interface CachedGuideAnswer {
  fullText: string;
  sources: SourceCitation[];
  provider: string;
  cachedAt: number;
}

export interface IResponseCache {
  get(key: string): Promise<CachedGuideAnswer | null>;
  set(key: string, value: CachedGuideAnswer): Promise<void>;
  size(): number;
}

export function buildChipCacheKey(params: {
  tourId: string;
  spaceId: string;
  period: TimePeriod;
  chipId: string;
}): string {
  return `${params.tourId}:${params.spaceId}:${params.period}:${params.chipId}`;
}

export class InMemoryLruResponseCache implements IResponseCache {
  private readonly cache = new Map<string, CachedGuideAnswer>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries: number, ttlMs: number) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  public async get(key: string): Promise<CachedGuideAnswer | null> {
    const hit = this.cache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.cachedAt > this.ttlMs) {
      this.cache.delete(key);
      return null;
    }
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  public async set(key: string, value: CachedGuideAnswer): Promise<void> {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) {
        this.cache.delete(oldest);
      }
    }
    this.cache.set(key, value);
  }

  public size(): number {
    return this.cache.size;
  }
}
