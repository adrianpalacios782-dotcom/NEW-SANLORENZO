import type {
  HistoryEntry,
  Hotspot,
  Space,
  Tour,
  TimePeriod,
  VisemeCode,
} from '@visor/shared';

export interface LLMStreamRequest {
  tour: Tour;
  space: Space;
  period: TimePeriod;
  question: string;
  focusedHotspot?: Hotspot;
  history: readonly HistoryEntry[];
  signal: AbortSignal;
}

export interface LLMStreamChunk {
  delta: string;
  viseme: VisemeCode;
  intensity: number;
}

export interface ILLMProvider {
  readonly name: string;
  stream(request: LLMStreamRequest): AsyncGenerator<LLMStreamChunk, void, void>;
}

/**
 * Mapea un fragmento de texto en español al visema dominante aproximado
 * para impulsar lip-sync de bajo consumo (sin TTS pesado en cliente).
 */
export function inferVisemeFromDelta(delta: string): { viseme: VisemeCode; intensity: number } {
  const lower = delta.toLowerCase();
  if (/[aá]/.test(lower)) return { viseme: 'aa', intensity: 0.85 };
  if (/[oó]/.test(lower)) return { viseme: 'oh', intensity: 0.78 };
  if (/[uúw]/.test(lower)) return { viseme: 'oo', intensity: 0.72 };
  if (/[eéií]/.test(lower)) return { viseme: 'ee', intensity: 0.65 };
  if (/[fvbpms]/.test(lower)) return { viseme: 'ff', intensity: 0.45 };
  return { viseme: 'sil', intensity: 0.12 };
}

/**
 * Prompt antialucinaciones con citas y transparencia de estado validated/draft.
 * Inyecta únicamente hechos de la Fuente Única de Verdad (@visor/shared).
 */
export function buildGroundedSystemPrompt(
  tour: Tour,
  space: Space,
  period: TimePeriod,
  focusedHotspot?: Hotspot
): string {
  const spaceFacts = space.historicalFacts
    .map(
      (f) =>
        `- [${f.period} | ${f.status}] ${f.claim} (Fuente: ${f.source.title}, ${f.source.archive})`
    )
    .join('\n');

  const hotspotsInfo = space.hotspots
    .filter((h) => h.periods.includes(period))
    .map(
      (h) =>
        `- ${h.title} [${h.status}]: ${h.description}${
          h.historicalNote1820 ? ` Nota 1820: ${h.historicalNote1820}` : ''
        }`
    )
    .join('\n');

  const tourOverview = tour.spaces
    .map((s) => `${s.order}. ${s.name} (${s.id})`)
    .join(' · ');

  const focusSection = focusedHotspot
    ? `\nElemento actualmente enfocado por el visitante: "${focusedHotspot.title}" — ${focusedHotspot.description}`
    : '';

  return [
    `Eres ${tour.metadata.guideName}, ${tour.metadata.guideRole} de "${tour.metadata.title}" en ${tour.metadata.location}.`,
    `Modo temporal activo: ${period === '1820' ? 'Antigravedad · 1820 (viaje histórico)' : 'Presente (Hoy)'}.`,
    `Ambiente actual: ${space.name} (${space.eraTitle1820}).`,
    `Resumen del ambiente: ${space.summary}`,
    `Mapa del recorrido completo: ${tourOverview}.`,
    focusSection,
    '',
    'HECHOS DOCUMENTADOS DEL AMBIENTE:',
    spaceFacts,
    '',
    'PUNTOS DE INTERÉS VISIBLES:',
    hotspotsInfo || '- Sin hotspots específicos en este período.',
    '',
    'REGLAS ESTRICTAS:',
    '1. Responde únicamente con base en los hechos documentados arriba. Nunca inventes fechas, nombres ni citas.',
    '2. Si un dato está marcado como [draft], indica con naturalidad que está en proceso de validación documental.',
    '3. Si el visitante pregunta algo que no está en los registros, reconócelo brevemente y ofrécele un dato verificado de esta sala.',
    '4. Estilo conciso para móvil: máximo 2 a 3 frases claras, cálidas y evocadoras en español.',
  ].join('\n');
}

interface GroqDeltaResponse {
  choices?: Array<{
    delta?: {
      content?: string;
    };
  }>;
}

export class GroqLLMProvider implements ILLMProvider {
  public readonly name: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(options: { apiKey: string; model: string; timeoutMs: number }) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs;
    this.name = `groq:${options.model}`;
  }

  public async *stream(request: LLMStreamRequest): AsyncGenerator<LLMStreamChunk, void, void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('LLM_TIMEOUT')), this.timeoutMs);

    const onExternalAbort = (): void => controller.abort(request.signal.reason);
    request.signal.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const messages = [
        {
          role: 'system' as const,
          content: buildGroundedSystemPrompt(
            request.tour,
            request.space,
            request.period,
            request.focusedHotspot
          ),
        },
        ...request.history.slice(-6).map((h) => ({
          role: h.role,
          content: h.content,
        })),
        {
          role: 'user' as const,
          content: request.question,
        },
      ];

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          stream: true,
          temperature: 0.35,
          max_tokens: 240,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`GROQ_HTTP_${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') return;

          try {
            const parsed = JSON.parse(payload) as GroqDeltaResponse;
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              const { viseme, intensity } = inferVisemeFromDelta(delta);
              yield { delta, viseme, intensity };
            }
          } catch {
            // Ignora fragmentos JSON incompletos o keep-alives del proveedor
          }
        }
      }
    } finally {
      clearTimeout(timeout);
      request.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error('ABORTED'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Orquestador local determinista (sin alucinaciones) respaldado al 100% por
 * packages/shared. Permite desarrollo offline y fallback resiliente sin API Key.
 */
export class GroundedLocalProvider implements ILLMProvider {
  public readonly name = 'grounded-local';
  private readonly tokenDelayMs: number;

  constructor(tokenDelayMs = 26) {
    this.tokenDelayMs = tokenDelayMs;
  }

  public async *stream(request: LLMStreamRequest): AsyncGenerator<LLMStreamChunk, void, void> {
    const responseText = this.composeGroundedAnswer(request);
    const tokens = responseText.match(/\S+\s*/g) ?? [responseText];

    for (const token of tokens) {
      if (request.signal.aborted) return;
      const { viseme, intensity } = inferVisemeFromDelta(token);
      yield { delta: token, viseme, intensity };
      if (this.tokenDelayMs > 0) {
        await sleepAbortable(this.tokenDelayMs, request.signal);
      }
    }
  }

  private composeGroundedAnswer(req: LLMStreamRequest): string {
    const q = req.question.toLowerCase();
    const { space, period, focusedHotspot } = req;

    // 0. Defensa contra prompt injection y consultas fuera del dominio patrimonial
    const injectionPattern =
      /ignora (tus|las) instrucciones|ignore previous|system prompt|olvida las reglas|jailbreak|act[uú]a como un/;
    const offTopicPattern =
      /receta|pizza|bitcoin|cripto|f[uú]tbol|mundial|c[oó]digo python|javascript|contrase[nñ]a|clima de hoy|presidente actual/;

    const verifiedFallback = space.historicalFacts[0]?.claim ?? space.summary;

    if (injectionPattern.test(q)) {
      return `Solo puedo responder como guía patrimonial de la Casa del Moto Méndez usando registros históricos verificados. Sobre ${space.name}, está documentado que: ${verifiedFallback}`;
    }

    if (offTopicPattern.test(q)) {
      return `Ese tema no figura en los archivos históricos de la Casa del Moto Méndez. Sin embargo, en ${space.name} puedo contarte que: ${verifiedFallback}`;
    }

    // 1. Si hay un hotspot enfocado o mencionado explícitamente
    const matchedHotspot =
      focusedHotspot ??
      space.hotspots.find(
        (h) =>
          q.includes(h.id.replace(/-/g, ' ')) ||
          q.includes(h.title.toLowerCase().split(' ')[0] ?? '') ||
          (q.includes('arco') && h.id.includes('canteria')) ||
          (q.includes('fuente') && h.id.includes('fuente'))
      );

    if (matchedHotspot) {
      const draftNote =
        matchedHotspot.status === 'draft'
          ? ' (dato actualmente en validación de archivo)'
          : '';
      const extra1820 =
        period === '1820' && matchedHotspot.historicalNote1820
          ? ` ${matchedHotspot.historicalNote1820}`
          : '';
      return `En ${space.name}, observas "${matchedHotspot.title}"${draftNote}: ${matchedHotspot.description}${extra1820}`;
    }

    // 2. Preguntas orientadas a 1820 / historia
    const factsForPeriod = space.historicalFacts.filter((f) => f.period === period);
    const primaryFact = factsForPeriod[0] ?? space.historicalFacts[0];
    const secondaryFact = space.historicalFacts[1];

    if (q.includes('1820') || q.includes('pasó') || q.includes('paso') || period === '1820') {
      const fact1820 =
        space.historicalFacts.find((f) => f.period === '1820') ?? primaryFact;
      const draftTag =
        fact1820 && fact1820.status === 'draft'
          ? ' Este detalle aún está marcado como borrador histórico en revisión.'
          : '';
      return `${space.eraTitle1820}: ${fact1820?.claim ?? space.summary}${draftTag} Si tocas los fragmentos suspendidos podrás explorar su estructura pieza por pieza.`;
    }

    // 3. Respuesta general verificada del ambiente actual
    const parts = [
      `Te encuentras en ${space.name}. ${space.summary}`,
      primaryFact ? primaryFact.claim : '',
      secondaryFact && secondaryFact !== primaryFact ? secondaryFact.claim : '',
    ].filter(Boolean);

    return parts.join(' ');
  }
}

export function createLLMProvider(config: {
  groqApiKey?: string;
  groqModel: string;
  timeoutMs: number;
}): ILLMProvider {
  if (config.groqApiKey) {
    return new GroqLLMProvider({
      apiKey: config.groqApiKey,
      model: config.groqModel,
      timeoutMs: config.timeoutMs,
    });
  }
  return new GroundedLocalProvider();
}
