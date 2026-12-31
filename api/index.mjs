/**
 * Vercel Function (Node.js + Fluid Compute) que expone el backend Express 5
 * de apps/server bajo /api/* y /health en el mismo dominio que el frontend.
 *
 * - Usa el build compilado (apps/server/dist) generado por `pnpm run build`.
 * - Las sesiones, caché LRU y analítica viven en memoria por instancia
 *   (Fluid Compute reutiliza instancias); para persistencia real usar Redis.
 * - El streaming SSE de /api/guide/stream está soportado por el runtime Node.
 */
import { createApp } from '../apps/server/dist/server.js';

const { app } = createApp();

export default app;
