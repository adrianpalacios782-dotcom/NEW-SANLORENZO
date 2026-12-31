import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
import express, { type Express } from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import { env, type ServerEnv } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createStreamRouter } from './routes/stream.js';
import { createTourRouter } from './routes/tour.js';
import {
  InMemoryAnalyticsStore,
  type IAnalyticsStore,
} from './services/analyticsStore.js';
import { createLLMProvider, type ILLMProvider } from './services/llmOrchestrator.js';
import {
  InMemoryLruResponseCache,
  InMemoryLruSessionStore,
  type IResponseCache,
  type ISessionStore,
} from './services/sessionStore.js';

export interface AppDependencies {
  config?: ServerEnv;
  sessionStore?: ISessionStore;
  responseCache?: IResponseCache;
  llmProvider?: ILLMProvider;
  analyticsStore?: IAnalyticsStore;
}

export interface ServerAppBundle {
  app: Express;
  sessionStore: ISessionStore;
  responseCache: IResponseCache;
  llmProvider: ILLMProvider;
  analyticsStore: IAnalyticsStore;
}

export function createApp(deps: AppDependencies = {}): ServerAppBundle {
  const config = deps.config ?? env;
  const app = express();

  // Confianza en reverse proxy para req.ip correcto en rate-limiting productivo
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const allowedOrigins = config.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      // Mismo origen (frontend y API servidos desde el mismo dominio, p. ej. Vercel)
      const forwardedHost = req.headers['x-forwarded-host'];
      const requestHost =
        (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ?? req.headers.host;
      let isSameOrigin = false;
      if (origin !== undefined && requestHost !== undefined) {
        try {
          isSameOrigin = new URL(origin).host === requestHost;
        } catch {
          isSameOrigin = false;
        }
      }
      // Permite peticiones sin Origin, mismo origen, whitelisted y LAN privada en desarrollo
      const isPrivateLan =
        config.NODE_ENV !== 'production' &&
        origin !== undefined &&
        /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(
          origin
        );
      const allowed =
        !origin ||
        isSameOrigin ||
        allowedOrigins.includes('*') ||
        allowedOrigins.includes(origin) ||
        isPrivateLan;
      if (!allowed) {
        callback(new Error('CORS_ORIGIN_DENIED'));
        return;
      }
      callback(null, {
        origin: true,
        methods: ['GET', 'POST', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      });
    })
  );

  // Compresión HTTP estándar pero NUNCA sobre Server-Sent Events (para latencia token a token <50ms)
  app.use(
    compression({
      filter: (req, res) => {
        if (req.path.endsWith('/stream')) return false;
        const contentType = res.getHeader('Content-Type');
        if (typeof contentType === 'string' && contentType.includes('text/event-stream')) {
          return false;
        }
        return compression.filter(req, res);
      },
    })
  );

  app.use(express.json({ limit: '64kb' }));

  const sessionStore =
    deps.sessionStore ??
    new InMemoryLruSessionStore({
      maxEntries: config.SESSION_MAX_ENTRIES,
      ttlMs: config.SESSION_TTL_MS,
    });

  const responseCache =
    deps.responseCache ??
    new InMemoryLruResponseCache(config.CACHE_MAX_ENTRIES, config.CACHE_TTL_MS);

  const llmProvider =
    deps.llmProvider ??
    createLLMProvider({
      groqApiKey: config.GROQ_API_KEY,
      groqModel: config.GROQ_MODEL,
      timeoutMs: config.LLM_TIMEOUT_MS,
    });

  const analyticsStore = deps.analyticsStore ?? new InMemoryAnalyticsStore();

  const guideRateLimiter = createRateLimiter({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    maxRequests: config.RATE_LIMIT_MAX_REQUESTS,
  });

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'visor-de-bolsillo-api',
      provider: llmProvider.name,
      activeSessions: sessionStore.size(),
      cachedChipResponses: responseCache.size(),
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/network-info', (_req, res) => {
    const ifaces = networkInterfaces();
    const candidates: Array<{ name: string; address: string; score: number }> = [];

    for (const [name, entries] of Object.entries(ifaces)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family !== 'IPv4' || info.internal || info.address.startsWith('169.254.')) continue;
        const lower = name.toLowerCase();
        // Prioriza Wi-Fi / Ethernet reales sobre adaptadores virtuales (vEthernet, WSL, Docker)
        let score = 10;
        if (/wi-?fi|wlan|wireless/.test(lower)) score += 50;
        else if (/ethernet|en0|eth/.test(lower)) score += 35;
        if (/vethernet|wsl|docker|vmware|virtualbox|hyper-v|tailscale/.test(lower)) score -= 40;
        if (info.address.startsWith('192.168.')) score += 20;
        candidates.push({ name, address: info.address, score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const lanIps = candidates.map((c) => c.address);
    const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null;

    res.json({
      lanIp: lanIps[0] ?? null,
      lanIps,
      publicUrl: process.env.PUBLIC_APP_URL ?? vercelProdUrl,
    });
  });

  app.use('/api/tours', createTourRouter());
  app.use('/api/analytics', createAnalyticsRouter(analyticsStore));
  app.use(
    '/api/guide',
    guideRateLimiter,
    createStreamRouter({ sessionStore, responseCache, llmProvider, analyticsStore })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, sessionStore, responseCache, llmProvider, analyticsStore };
}

const isMainModule =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const { app, sessionStore, llmProvider } = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'Visor de Bolsillo API lista',
        port: env.PORT,
        provider: llmProvider.name,
        corsOrigin: env.CORS_ORIGIN,
      })
    );
  });

  const shutdown = (): void => {
    sessionStore.dispose();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
