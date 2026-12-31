export type ClientAnalyticsEventType =
  | 'space_visit'
  | 'era_1820_toggle'
  | 'hotspot_open'
  | 'guide_question'
  | 'postcard_download'
  | 'language_switch'
  | 'auto_tour_start'
  | 'quiz_completed'
  | 'cinematic_1817_play'
  | 'ar_camera_start';

export interface ClientAnalyticsPayload {
  type: ClientAnalyticsEventType;
  sessionId?: string;
  spaceId?: string;
  period?: 'present' | '1820';
  language?: 'es' | 'en';
  label?: string;
}

const SESSION_KEY = 'visor-bolsillo-session-id';

export function getOrCreateVisitorSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing && existing.length >= 8) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `visor-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return `visor-${Date.now()}`;
  }
}

/**
 * Envío silencioso y no bloqueante de analítica anónima para el Panel Municipal.
 */
export function trackAnalyticsEvent(payload: ClientAnalyticsPayload): void {
  const body = JSON.stringify({
    ...payload,
    sessionId: payload.sessionId ?? getOrCreateVisitorSessionId(),
  });

  try {
    void fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Nunca interrumpe la experiencia del visitante en modo offline
  }
}
