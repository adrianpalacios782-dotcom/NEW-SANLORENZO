import { Router, type Request, type Response } from 'express';
import {
  AnalyticsEventInputSchema,
  type IAnalyticsStore,
} from '../services/analyticsStore.js';

export function createAnalyticsRouter(store: IAnalyticsStore): Router {
  const router = Router();

  router.post('/event', (req: Request, res: Response) => {
    const event = AnalyticsEventInputSchema.parse(req.body);
    store.record(event);
    res.status(202).json({ accepted: true });
  });

  router.get('/summary', (_req: Request, res: Response) => {
    res.json(store.getSummary());
  });

  return router;
}
