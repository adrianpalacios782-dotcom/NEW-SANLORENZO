import { z } from 'zod';

/**
 * Convención estricta ASCII kebab-case para rutas de activos.
 * Evita errores 404 por normalización Unicode (NFC/NFD) en CDNs Linux.
 */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WEBP_PATH_RE = /^\/assets\/[a-z0-9/-]+\.webp$/;
const AUDIO_PATH_RE = /^\/assets\/audio\/[a-z0-9-]+\.(?:mp3|opus)$/;
const GLB_PATH_RE = /^\/assets\/models\/[a-z0-9-]+\.glb$/;

export const SlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(SLUG_RE, 'Debe ser un identificador ASCII en kebab-case');

export const TourIdSchema = SlugSchema;
export const SpaceIdSchema = SlugSchema;
export const HotspotIdSchema = SlugSchema;

/** Período temporal soportado por el TimeSlider y el shader GLSL */
export const TimePeriodSchema = z.enum(['present', '1820']);
export type TimePeriod = z.infer<typeof TimePeriodSchema>;

/** Estado editorial del dato histórico (antialucinaciones y transparencia) */
export const ValidationStatusSchema = z.enum(['validated', 'draft']);
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;

/** Coordenada 3D sobre la esfera panorámica (radio típico 10 unidades) */
export const Vector3Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});
export type Vector3Dto = z.infer<typeof Vector3Schema>;

/** Orientación inicial de cámara en grados */
export const CameraOrientationSchema = z.object({
  yawDeg: z.number().min(-180).max(180),
  pitchDeg: z.number().min(-85).max(85),
  fovDeg: z.number().min(45).max(100).default(72),
});
export type CameraOrientation = z.infer<typeof CameraOrientationSchema>;

/** Proyección geométrica exacta para evitar distorsión en panorámicas cilíndricas o fotos */
export const PanoramaProjectionSchema = z.object({
  type: z.enum(['cylindrical', 'equirectangular', 'gaussian-splat']).default('cylindrical'),
  /** Campo de visión horizontal real cubierto por la imagen (grados) */
  hfovDeg: z.number().min(40).max(360).default(180),
  /** Relación ancho / alto real de la panorámica (ej. 2048 / 832 = 2.46) */
  aspectRatio: z.number().positive().default(2),
  /** Radio del cilindro o esfera de proyección */
  radius: z.number().positive().default(18),
});
export type PanoramaProjection = z.infer<typeof PanoramaProjectionSchema>;

/**
 * Estrategia progresiva de texturas WebP:
 * - mobile1024: primer pintado instantáneo (<= 350 KB)
 * - desktop2048: mejora silenciosa en pantallas grandes / alta densidad (<= 1 MB)
 */
export const PanoramaVariantSchema = z.object({
  mobile1024: z
    .string()
    .regex(WEBP_PATH_RE, 'La panorámica móvil debe ser WebP en /assets/... (ASCII kebab-case)'),
  desktop2048: z
    .string()
    .regex(WEBP_PATH_RE, 'La panorámica desktop debe ser WebP en /assets/... (ASCII kebab-case)'),
  dominantHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  skyHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});
export type PanoramaVariant = z.infer<typeof PanoramaVariantSchema>;

export const HotspotCategorySchema = z.enum([
  'architecture',
  'artifact',
  'fragment-1820',
  'nature',
  'story',
]);
export type HotspotCategory = z.infer<typeof HotspotCategorySchema>;

export const SourceCitationSchema = z.object({
  title: z.string().min(3).max(180),
  archive: z.string().min(2).max(140),
  year: z.string().min(4).max(32).optional(),
});
export type SourceCitation = z.infer<typeof SourceCitationSchema>;

export const HotspotSchema = z.object({
  id: HotspotIdSchema,
  title: z.string().min(2).max(96),
  subtitle: z.string().min(2).max(120),
  category: HotspotCategorySchema,
  periods: z.array(TimePeriodSchema).min(1),
  position: Vector3Schema,
  /** Ángulo en grados desde el centro de la cámara para activar el foco de mirada */
  gazeThresholdDeg: z.number().min(4).max(25).default(11),
  description: z.string().min(10).max(600),
  historicalNote1820: z.string().min(10).max(600).optional(),
  /** Si es un fragmento flotante del modo Antigravedad 1820 */
  antiGravityFragment: z
    .object({
      levitationAmplitude: z.number().min(0).max(2).default(0.45),
      reassemblePrompt: z.string().min(4).max(120),
    })
    .optional(),
  imageUrl: z.string().regex(WEBP_PATH_RE).optional(),
  imagePosition: z.string().min(3).max(32).optional(),
  status: ValidationStatusSchema,
  sources: z.array(SourceCitationSchema).min(1),
});
export type Hotspot = z.infer<typeof HotspotSchema>;

export const PortalLinkSchema = z.object({
  id: SlugSchema,
  targetSpaceId: SpaceIdSchema,
  label: z.string().min(2).max(64),
  position: Vector3Schema,
});
export type PortalLink = z.infer<typeof PortalLinkSchema>;

export const SubtitleCueSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().positive(),
  es: z.string().min(1).max(320),
  en: z.string().min(1).max(320).optional(),
});
export type SubtitleCue = z.infer<typeof SubtitleCueSchema>;

export const SpaceNarrationSchema = z.object({
  trackId: SlugSchema,
  audioUrl: z.string().regex(AUDIO_PATH_RE),
  durationSec: z.number().positive().max(300),
  cues: z.array(SubtitleCueSchema).min(1),
});
export type SpaceNarration = z.infer<typeof SpaceNarrationSchema>;

export const HistoricalFactSchema = z.object({
  id: SlugSchema,
  claim: z.string().min(10).max(400),
  period: TimePeriodSchema,
  status: ValidationStatusSchema,
  source: SourceCitationSchema,
});
export type HistoricalFact = z.infer<typeof HistoricalFactSchema>;

export const QuickChipSchema = z.object({
  id: SlugSchema,
  label: z.string().min(2).max(44),
  prompt: z.string().min(4).max(200),
  icon: z.enum(['spark', 'restore', 'compass', 'arch', 'history']),
  periodHint: TimePeriodSchema.optional(),
});
export type QuickChip = z.infer<typeof QuickChipSchema>;

export const MapCoordSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});
export type MapCoord = z.infer<typeof MapCoordSchema>;

export const QuizQuestionSchema = z.object({
  id: SlugSchema,
  prompt: z.string().min(8).max(200),
  options: z.array(z.string().min(1).max(120)).min(3).max(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(10).max(320),
  source: SourceCitationSchema,
});
export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;

export const CinematicSceneSchema = z.object({
  id: SlugSchema,
  yearLabel: z.string().min(4).max(32),
  title: z.string().min(3).max(96),
  subtitle: z.string().min(3).max(140),
  imageUrl: z.string().regex(WEBP_PATH_RE),
  ambientType: z.enum(['wind', 'candle', 'cavalry', 'courtyard']),
  durationSec: z.number().min(5).max(25),
  kenBurns: z.object({
    fromScale: z.number().min(1).max(1.25),
    toScale: z.number().min(1).max(1.25),
    fromX: z.number().min(-8).max(8),
    toX: z.number().min(-8).max(8),
  }),
  narrationEs: z.string().min(15).max(320),
  narrationEn: z.string().min(15).max(320),
  disclaimer: z.string().min(8).max(120),
});
export type CinematicScene = z.infer<typeof CinematicSceneSchema>;

export const SpaceSchema = z.object({
  id: SpaceIdSchema,
  order: z.number().int().positive(),
  name: z.string().min(2).max(80),
  eraTitle1820: z.string().min(2).max(100),
  summary: z.string().min(15).max(360),
  thumbnailUrl: z.string().regex(WEBP_PATH_RE).optional(),
  mapCoord: MapCoordSchema.default({ x: 50, y: 50 }),
  projection: PanoramaProjectionSchema.default({
    type: 'cylindrical',
    hfovDeg: 180,
    aspectRatio: 2,
    radius: 18,
  }),
  panoramas: z.object({
    present: PanoramaVariantSchema,
    '1820': PanoramaVariantSchema,
  }),
  /** Mapa de profundidad 2.5D (escala de grises WebP <= 80 KB) para Relief Parallax GLSL */
  depthMapUrl: z.string().regex(WEBP_PATH_RE).optional(),
  /** Salas vecinas para precarga predictiva con createImageBitmap() */
  adjacentSpaceIds: z.array(SpaceIdSchema),
  initialCamera: CameraOrientationSchema,
  portals: z.array(PortalLinkSchema),
  hotspots: z.array(HotspotSchema),
  narration: SpaceNarrationSchema,
  historicalFacts: z.array(HistoricalFactSchema).min(1),
  quickChips: z.array(QuickChipSchema).min(1).max(4),
  status: ValidationStatusSchema,
  sources: z.array(SourceCitationSchema).min(1),
  updatedAt: z.string().datetime(),
});
export type Space = z.infer<typeof SpaceSchema>;

export const TourMetadataSchema = z.object({
  id: TourIdSchema,
  title: z.string().min(3).max(120),
  subtitle: z.string().min(3).max(180),
  location: z.string().min(3).max(120),
  eraYear: z.number().int().min(1500).max(2100).default(1820),
  guideName: z.string().min(2).max(48),
  guideRole: z.string().min(2).max(64),
  avatarModelUrl: z.string().regex(GLB_PATH_RE).optional(),
  coverImageUrl: z.string().regex(WEBP_PATH_RE).optional(),
  defaultSpaceId: SpaceIdSchema,
  status: ValidationStatusSchema,
  version: z.string().min(3).max(24),
  updatedAt: z.string().datetime(),
});
export type TourMetadata = z.infer<typeof TourMetadataSchema>;

export const TourSchema = z
  .object({
    metadata: TourMetadataSchema,
    spaces: z.array(SpaceSchema).min(1),
  })
  .superRefine((tour, ctx) => {
    const ids = new Set(tour.spaces.map((s) => s.id));
    if (!ids.has(tour.metadata.defaultSpaceId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['metadata', 'defaultSpaceId'],
        message: `defaultSpaceId "${tour.metadata.defaultSpaceId}" no existe en spaces`,
      });
    }
    for (const [idx, space] of tour.spaces.entries()) {
      for (const adj of space.adjacentSpaceIds) {
        if (!ids.has(adj)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['spaces', idx, 'adjacentSpaceIds'],
            message: `Sala adyacente "${adj}" no existe en el tour`,
          });
        }
      }
      for (const portal of space.portals) {
        if (!ids.has(portal.targetSpaceId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['spaces', idx, 'portals'],
            message: `Portal "${portal.id}" apunta a sala inexistente "${portal.targetSpaceId}"`,
          });
        }
      }
    }
  });
export type Tour = z.infer<typeof TourSchema>;

/* -------------------------------------------------------------------------- */
/* Contratos de Conversación, Historial de Sesión y Streaming SSE             */
/* -------------------------------------------------------------------------- */

export const HistoryRoleSchema = z.enum(['user', 'assistant']);
export type HistoryRole = z.infer<typeof HistoryRoleSchema>;

export const HistoryEntrySchema = z.object({
  id: z.string().min(4).max(64),
  role: HistoryRoleSchema,
  content: z.string().min(1).max(2000),
  spaceId: SpaceIdSchema,
  period: TimePeriodSchema,
  timestamp: z.number().int().positive(),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

export const SessionRecordSchema = z.object({
  sessionId: z.string().min(8).max(80),
  tourId: TourIdSchema,
  visitedSpaceIds: z.array(SpaceIdSchema),
  history: z.array(HistoryEntrySchema),
  createdAt: z.number().int().positive(),
  lastAccessedAt: z.number().int().positive(),
});
export type SessionRecord = z.infer<typeof SessionRecordSchema>;

export const ChatStreamRequestSchema = z.object({
  sessionId: z.string().min(8).max(80),
  tourId: TourIdSchema.default('casa-moto-mendez'),
  spaceId: SpaceIdSchema,
  period: TimePeriodSchema.default('1820'),
  question: z.string().trim().min(2).max(500),
  chipId: SlugSchema.optional(),
  hotspotId: HotspotIdSchema.optional(),
});
export type ChatStreamRequest = z.infer<typeof ChatStreamRequestSchema>;

export const VisemeCodeSchema = z.enum(['sil', 'aa', 'ee', 'oh', 'oo', 'ff']);
export type VisemeCode = z.infer<typeof VisemeCodeSchema>;

export const SSEMetaEventSchema = z.object({
  type: z.literal('meta'),
  requestId: z.string(),
  sessionId: z.string(),
  spaceId: SpaceIdSchema,
  period: TimePeriodSchema,
  cached: z.boolean(),
  validationStatus: ValidationStatusSchema,
  provider: z.string(),
});

export const SSETokenEventSchema = z.object({
  type: z.literal('token'),
  delta: z.string(),
  index: z.number().int().nonnegative(),
});

export const SSEAudioCueEventSchema = z.object({
  type: z.literal('audio_cue'),
  viseme: VisemeCodeSchema,
  intensity: z.number().min(0).max(1),
  timestampMs: z.number().nonnegative(),
});

export const SSEDoneEventSchema = z.object({
  type: z.literal('done'),
  fullText: z.string(),
  sources: z.array(SourceCitationSchema),
  durationMs: z.number().nonnegative(),
  cached: z.boolean(),
});

export const SSEErrorEventSchema = z.object({
  type: z.literal('error'),
  code: z.string(),
  message: z.string(),
});

export const SSEEventSchema = z.discriminatedUnion('type', [
  SSEMetaEventSchema,
  SSETokenEventSchema,
  SSEAudioCueEventSchema,
  SSEDoneEventSchema,
  SSEErrorEventSchema,
]);
export type SSEEvent = z.infer<typeof SSEEventSchema>;

/* -------------------------------------------------------------------------- */
/* Contratos REST de consulta de Salas y Hotspots                             */
/* -------------------------------------------------------------------------- */

export const HotspotFilterQuerySchema = z.object({
  period: TimePeriodSchema.optional(),
  category: HotspotCategorySchema.optional(),
  status: ValidationStatusSchema.optional(),
});
export type HotspotFilterQuery = z.infer<typeof HotspotFilterQuerySchema>;

export const SpaceHotspotsResponseSchema = z.object({
  tourId: TourIdSchema,
  spaceId: SpaceIdSchema,
  period: TimePeriodSchema.optional(),
  total: z.number().int().nonnegative(),
  hotspots: z.array(HotspotSchema),
});
export type SpaceHotspotsResponse = z.infer<typeof SpaceHotspotsResponseSchema>;
