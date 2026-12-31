import { z } from 'zod';

export const AnalyticsEventTypeSchema = z.enum([
  'space_visit',
  'era_1820_toggle',
  'hotspot_open',
  'guide_question',
  'postcard_download',
  'language_switch',
  'auto_tour_start',
  'quiz_completed',
  'cinematic_1817_play',
  'ar_camera_start',
]);
export type AnalyticsEventType = z.infer<typeof AnalyticsEventTypeSchema>;

export const AnalyticsEventInputSchema = z.object({
  type: AnalyticsEventTypeSchema,
  sessionId: z.string().min(4).max(80).optional(),
  spaceId: z.string().min(2).max(64).optional(),
  period: z.enum(['present', '1820']).optional(),
  language: z.enum(['es', 'en']).optional(),
  label: z.string().trim().min(1).max(120).optional(),
});
export type AnalyticsEventInput = z.infer<typeof AnalyticsEventInputSchema>;

export interface AnalyticsRecentItem {
  type: AnalyticsEventType;
  spaceId?: string;
  label?: string;
  timestamp: number;
}

export interface AnalyticsSummary {
  startedAt: number;
  totalEvents: number;
  uniqueSessions: number;
  spaceVisits: Record<string, number>;
  era1820Activations: number;
  languageCounts: { es: number; en: number };
  postcardsGenerated: number;
  autoToursStarted: number;
  quizzesCompleted: number;
  totalQuestions: number;
  topQuestions: Array<{ question: string; count: number }>;
  topHotspots: Array<{ title: string; count: number }>;
  recentActivity: AnalyticsRecentItem[];
}

export interface IAnalyticsStore {
  record(event: AnalyticsEventInput): void;
  getSummary(): AnalyticsSummary;
}

/**
 * Almacén de analítica turística en vivo (desacoplado para migrar a Postgres / BigQuery).
 * Registra eventos anónimos de navegación y preguntas frecuentes para gestión municipal.
 */
export class InMemoryAnalyticsStore implements IAnalyticsStore {
  private readonly startedAt = Date.now();
  private totalEvents = 0;
  private readonly sessions = new Set<string>();
  private readonly spaceVisits = new Map<string, number>();
  private readonly questionCounts = new Map<string, number>();
  private readonly hotspotCounts = new Map<string, number>();
  private era1820Activations = 0;
  private languageCounts = { es: 0, en: 0 };
  private postcardsGenerated = 0;
  private autoToursStarted = 0;
  private quizzesCompleted = 0;
  private totalQuestions = 0;
  private readonly recentActivity: AnalyticsRecentItem[] = [];

  public record(event: AnalyticsEventInput): void {
    this.totalEvents += 1;
    if (event.sessionId) {
      this.sessions.add(event.sessionId);
    }

    switch (event.type) {
      case 'space_visit':
        if (event.spaceId) {
          this.spaceVisits.set(event.spaceId, (this.spaceVisits.get(event.spaceId) ?? 0) + 1);
        }
        break;
      case 'era_1820_toggle':
        if (event.period === '1820' || !event.period) {
          this.era1820Activations += 1;
        }
        break;
      case 'hotspot_open':
        if (event.label) {
          this.hotspotCounts.set(event.label, (this.hotspotCounts.get(event.label) ?? 0) + 1);
        }
        break;
      case 'guide_question':
        this.totalQuestions += 1;
        if (event.label) {
          const normalized = event.label.trim();
          this.questionCounts.set(normalized, (this.questionCounts.get(normalized) ?? 0) + 1);
        }
        break;
      case 'postcard_download':
        this.postcardsGenerated += 1;
        break;
      case 'language_switch':
        if (event.language === 'en') this.languageCounts.en += 1;
        else this.languageCounts.es += 1;
        break;
      case 'auto_tour_start':
        this.autoToursStarted += 1;
        break;
      case 'quiz_completed':
        this.quizzesCompleted += 1;
        break;
    }

    this.recentActivity.unshift({
      type: event.type,
      ...(event.spaceId ? { spaceId: event.spaceId } : {}),
      ...(event.label ? { label: event.label } : {}),
      timestamp: Date.now(),
    });
    if (this.recentActivity.length > 8) {
      this.recentActivity.length = 8;
    }
  }

  public getSummary(): AnalyticsSummary {
    const topQuestions = [...this.questionCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([question, count]) => ({ question, count }));

    const topHotspots = [...this.hotspotCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([title, count]) => ({ title, count }));

    return {
      startedAt: this.startedAt,
      totalEvents: this.totalEvents,
      uniqueSessions: this.sessions.size,
      spaceVisits: Object.fromEntries(this.spaceVisits),
      era1820Activations: this.era1820Activations,
      languageCounts: { ...this.languageCounts },
      postcardsGenerated: this.postcardsGenerated,
      autoToursStarted: this.autoToursStarted,
      quizzesCompleted: this.quizzesCompleted,
      totalQuestions: this.totalQuestions,
      topQuestions,
      topHotspots,
      recentActivity: [...this.recentActivity],
    };
  }
}
