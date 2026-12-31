import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createApp, type ServerAppBundle } from '../server.js';
import type { Server } from 'node:http';

describe('@visor/server — REST Tours & SSE Guide Stream', () => {
  let bundle: ServerAppBundle;
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    bundle = createApp();
    server = await new Promise<Server>((resolve) => {
      const s = bundle.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    bundle.sessionStore.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('responde /health con estado ok', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { status: string; provider: string };
    expect(data.status).toBe('ok');
    expect(data.provider).toBeTruthy();
  });

  it('acepta peticiones del mismo origen (frontend + API en un dominio, p. ej. Vercel)', async () => {
    const host = new URL(baseUrl).host;
    const res = await fetch(`${baseUrl}/api/analytics/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `https://${host}` },
      body: JSON.stringify({ type: 'space_visit', sessionId: 'same-origin-01', spaceId: 'fachada-principal' }),
    });
    expect(res.status).toBe(202);
  });

  it('filtra hotspots de 1820 validados con Zod', async () => {
    const res = await fetch(
      `${baseUrl}/api/tours/casa-moto-mendez/spaces/patio-principal/hotspots?period=1820`
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { total: number; hotspots: Array<{ id: string }> };
    expect(body.total).toBeGreaterThanOrEqual(2);
    expect(body.hotspots.some((h) => h.id === 'fragmento-canteria-1820')).toBe(true);
  });

  it('retorna 400 JSON uniforme si el query period es inválido', async () => {
    const res = await fetch(
      `${baseUrl}/api/tours/casa-moto-mendez/spaces/patio-principal/hotspots?period=1999`
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('transmite SSE (meta, token, audio_cue, done) y cachea chips', async () => {
    const payload = {
      sessionId: 'test-session-0001',
      tourId: 'casa-moto-mendez',
      spaceId: 'patio-principal',
      period: '1820',
      question: '¿Qué pasó en 1820?',
      chipId: 'que-paso-1820',
    };

    const res1 = await fetch(`${baseUrl}/api/guide/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(res1.status).toBe(200);
    expect(res1.headers.get('content-type')).toContain('text/event-stream');
    const text1 = await res1.text();
    expect(text1).toContain('event: meta');
    expect(text1).toContain('event: token');
    expect(text1).toContain('event: audio_cue');
    expect(text1).toContain('event: done');

    // Segunda llamada al mismo chip -> debe responder desde caché LRU
    const res2 = await fetch(`${baseUrl}/api/guide/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const text2 = await res2.text();
    expect(text2).toContain('"cached":true');
  });

  it('registra eventos y retorna resumen de analítica municipal en vivo', async () => {
    const postRes = await fetch(`${baseUrl}/api/analytics/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'space_visit',
        sessionId: 'mayor-demo-01',
        spaceId: 'fachada-principal',
      }),
    });
    expect(postRes.status).toBe(202);

    const summaryRes = await fetch(`${baseUrl}/api/analytics/summary`);
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as {
      totalEvents: number;
      spaceVisits: Record<string, number>;
      totalQuestions: number;
    };
    expect(summary.totalEvents).toBeGreaterThanOrEqual(1);
    expect(summary.spaceVisits['fachada-principal']).toBeGreaterThanOrEqual(1);
    expect(summary.totalQuestions).toBeGreaterThanOrEqual(1);
  });
});
