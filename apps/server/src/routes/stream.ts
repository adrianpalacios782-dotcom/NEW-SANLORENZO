import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import {
  ChatStreamRequestSchema,
  getSpaceById,
  getTourById,
  type SSEEvent,
} from '@visor/shared';
import { HttpError } from '../middleware/errorHandler.js';
import type { IAnalyticsStore } from '../services/analyticsStore.js';
import {
  buildChipCacheKey,
  type IResponseCache,
  type ISessionStore,
} from '../services/sessionStore.js';
import {
  inferVisemeFromDelta,
  type ILLMProvider,
} from '../services/llmOrchestrator.js';

export interface StreamRouterDeps {
  sessionStore: ISessionStore;
  responseCache: IResponseCache;
  llmProvider: ILLMProvider;
  analyticsStore?: IAnalyticsStore;
}

function writeSSE(res: Response, event: SSEEvent): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function createStreamRouter(deps: StreamRouterDeps): Router {
  const router = Router();

  /**
   * POST /api/guide/stream
   * Endpoint SSE (Server-Sent Events) para streaming de tokens del LLM
   * sincronizados con eventos `audio_cue` (visemas para el avatar 3D).
   */
  router.post('/stream', async (req: Request, res: Response) => {
    const parsed = ChatStreamRequestSchema.parse(req.body);
    const tour = getTourById(parsed.tourId);
    if (!tour) {
      throw new HttpError(404, 'TOUR_NOT_FOUND', `Tour "${parsed.tourId}" no encontrado.`);
    }

    const space = getSpaceById(tour, parsed.spaceId);
    if (!space) {
      throw new HttpError(404, 'SPACE_NOT_FOUND', `Sala "${parsed.spaceId}" no encontrada.`);
    }

    const focusedHotspot = parsed.hotspotId
      ? space.hotspots.find((h) => h.id === parsed.hotspotId)
      : undefined;

    // Gestión de sesión del lado servidor (nunca confiamos en history enviado por el cliente)
    const session = await deps.sessionStore.getOrCreate(parsed.sessionId, tour.metadata.id);
    const now = Date.now();
    await deps.sessionStore.appendHistory(parsed.sessionId, tour.metadata.id, {
      id: randomUUID(),
      role: 'user',
      content: parsed.question,
      spaceId: space.id,
      period: parsed.period,
      timestamp: now,
    });

    deps.analyticsStore?.record({
      type: 'guide_question',
      sessionId: parsed.sessionId,
      spaceId: space.id,
      period: parsed.period,
      label: parsed.question.slice(0, 120),
    });

    // Cabeceras SSE sin buffering (evita retención en proxies Nginx/Cloudflare)
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Propagación estricta de cancelación cuando el cliente aborta o cambia de sala
    const abortController = new AbortController();
    const onClose = (): void => {
      if (!res.writableEnded) {
        abortController.abort(new Error('CLIENT_DISCONNECTED'));
      }
    };
    // En Node 18+/Vercel, `req.close` puede dispararse al terminar el body POST;
    // usamos `req.aborted` + `res.close` para detectar desconexión real del cliente.
    req.on('aborted', onClose);
    res.on('close', onClose);

    const requestId = randomUUID();
    const startedAt = Date.now();

    // Caché exacta únicamente para Quick Chips (ahorro >50% tokens sin descontextualizar texto libre)
    const cacheKey = parsed.chipId
      ? buildChipCacheKey({
          tourId: tour.metadata.id,
          spaceId: space.id,
          period: parsed.period,
          chipId: parsed.chipId,
        })
      : null;

    const cachedHit = cacheKey ? await deps.responseCache.get(cacheKey) : null;

    writeSSE(res, {
      type: 'meta',
      requestId,
      sessionId: parsed.sessionId,
      spaceId: space.id,
      period: parsed.period,
      cached: cachedHit !== null,
      validationStatus: space.status,
      provider: cachedHit ? `cache:${cachedHit.provider}` : deps.llmProvider.name,
    });

    let fullText = '';
    let tokenIndex = 0;

    try {
      if (cachedHit) {
        const chunks = cachedHit.fullText.match(/\S+\s*/g) ?? [cachedHit.fullText];
        for (const delta of chunks) {
          if (abortController.signal.aborted) break;
          fullText += delta;
          writeSSE(res, { type: 'token', delta, index: tokenIndex++ });
          const { viseme, intensity } = inferVisemeFromDelta(delta);
          writeSSE(res, {
            type: 'audio_cue',
            viseme,
            intensity,
            timestampMs: Date.now() - startedAt,
          });
          await sleepAbortable(14, abortController.signal);
        }
      } else {
        const stream = deps.llmProvider.stream({
          tour,
          space,
          period: parsed.period,
          question: parsed.question,
          focusedHotspot,
          history: session.history,
          signal: abortController.signal,
        });

        for await (const chunk of stream) {
          if (abortController.signal.aborted) break;
          fullText += chunk.delta;
          writeSSE(res, { type: 'token', delta: chunk.delta, index: tokenIndex++ });
          writeSSE(res, {
            type: 'audio_cue',
            viseme: chunk.viseme,
            intensity: chunk.intensity,
            timestampMs: Date.now() - startedAt,
          });
        }

        if (!abortController.signal.aborted && cacheKey && fullText.trim().length > 0) {
          await deps.responseCache.set(cacheKey, {
            fullText,
            sources: space.sources,
            provider: deps.llmProvider.name,
            cachedAt: Date.now(),
          });
        }
      }

      if (!abortController.signal.aborted) {
        if (fullText.trim().length > 0) {
          await deps.sessionStore.appendHistory(parsed.sessionId, tour.metadata.id, {
            id: randomUUID(),
            role: 'assistant',
            content: fullText,
            spaceId: space.id,
            period: parsed.period,
            timestamp: Date.now(),
          });
        }

        writeSSE(res, {
          type: 'audio_cue',
          viseme: 'sil',
          intensity: 0,
          timestampMs: Date.now() - startedAt,
        });

        writeSSE(res, {
          type: 'done',
          fullText,
          sources: cachedHit ? cachedHit.sources : space.sources,
          durationMs: Date.now() - startedAt,
          cached: cachedHit !== null,
        });
      }
    } catch (err) {
      if (!abortController.signal.aborted) {
        const message =
          err instanceof Error ? err.message : 'Error generando respuesta de la guía IA.';
        writeSSE(res, {
          type: 'error',
          code: 'STREAM_FAILED',
          message,
        });
      }
    } finally {
      req.off('aborted', onClose);
      res.off('close', onClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  return router;
}
