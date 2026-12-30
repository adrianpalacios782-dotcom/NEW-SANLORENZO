import { Router, type Request, type Response } from 'express';
import {
  HotspotFilterQuerySchema,
  SpaceHotspotsResponseSchema,
  SpaceIdSchema,
  TOURS_CATALOG,
  TourIdSchema,
  getSpaceById,
  getTourById,
} from '@visor/shared';
import { HttpError } from '../middleware/errorHandler.js';

export function createTourRouter(): Router {
  const router = Router();

  /**
   * GET /api/tours
   * Catálogo multi-sitio (listo para sumar Iglesia de San Lorenzo o rutas del valle).
   */
  router.get('/', (_req: Request, res: Response) => {
    const tours = Object.values(TOURS_CATALOG).map((t) => ({
      ...t.metadata,
      spaceCount: t.spaces.length,
    }));
    res.json({ tours });
  });

  /**
   * GET /api/tours/:tourId
   * Manifiesto completo de un sitio patrimonial validado desde @visor/shared.
   */
  router.get('/:tourId', (req: Request, res: Response) => {
    const tourId = TourIdSchema.parse(req.params.tourId);
    const tour = getTourById(tourId);
    if (!tour) {
      throw new HttpError(404, 'TOUR_NOT_FOUND', `Tour "${tourId}" no encontrado.`);
    }
    res.json(tour);
  });

  /**
   * GET /api/tours/:tourId/spaces/:spaceId
   * Detalle de sala + sugerencias de salas adyacentes para precarga predictiva.
   */
  router.get('/:tourId/spaces/:spaceId', (req: Request, res: Response) => {
    const tourId = TourIdSchema.parse(req.params.tourId);
    const spaceId = SpaceIdSchema.parse(req.params.spaceId);

    const tour = getTourById(tourId);
    if (!tour) {
      throw new HttpError(404, 'TOUR_NOT_FOUND', `Tour "${tourId}" no encontrado.`);
    }

    const space = getSpaceById(tour, spaceId);
    if (!space) {
      throw new HttpError(404, 'SPACE_NOT_FOUND', `Sala "${spaceId}" no encontrada.`);
    }

    const preloadTargets = space.adjacentSpaceIds
      .map((adjId) => getSpaceById(tour, adjId))
      .filter((s): s is NonNullable<typeof s> => s !== undefined)
      .map((s) => ({
        id: s.id,
        name: s.name,
        panoramas: s.panoramas,
      }));

    res.json({ space, preloadTargets });
  });

  /**
   * GET /api/tours/:tourId/spaces/:spaceId/hotspots?period=1820&category=fragment-1820
   * Consulta tipada con Zod de hotspots (Hoy o 1820).
   */
  router.get('/:tourId/spaces/:spaceId/hotspots', (req: Request, res: Response) => {
    const tourId = TourIdSchema.parse(req.params.tourId);
    const spaceId = SpaceIdSchema.parse(req.params.spaceId);
    const query = HotspotFilterQuerySchema.parse(req.query);

    const tour = getTourById(tourId);
    if (!tour) {
      throw new HttpError(404, 'TOUR_NOT_FOUND', `Tour "${tourId}" no encontrado.`);
    }

    const space = getSpaceById(tour, spaceId);
    if (!space) {
      throw new HttpError(404, 'SPACE_NOT_FOUND', `Sala "${spaceId}" no encontrada.`);
    }

    const filtered = space.hotspots.filter((hotspot) => {
      if (query.period && !hotspot.periods.includes(query.period)) return false;
      if (query.category && hotspot.category !== query.category) return false;
      if (query.status && hotspot.status !== query.status) return false;
      return true;
    });

    const payload = SpaceHotspotsResponseSchema.parse({
      tourId,
      spaceId,
      ...(query.period ? { period: query.period } : {}),
      total: filtered.length,
      hotspots: filtered,
    });

    res.json(payload);
  });

  return router;
}
