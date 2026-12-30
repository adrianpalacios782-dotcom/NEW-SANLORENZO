import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),
  GROQ_API_KEY: z.string().trim().min(10).optional(),
  GROQ_MODEL: z.string().default('llama-3.3-70b-versatile'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(2000).max(60000).default(20000),
  SESSION_TTL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .default(30 * 60 * 1000),
  SESSION_MAX_ENTRIES: z.coerce.number().int().min(10).default(1000),
  CACHE_TTL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .default(15 * 60 * 1000),
  CACHE_MAX_ENTRIES: z.coerce.number().int().min(10).default(300),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(5).default(45),
});

export type ServerEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): ServerEnv {
  return EnvSchema.parse(raw);
}

export const env: ServerEnv = loadEnv();
