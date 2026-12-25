import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import {
  buildFreightRoute,
  searchFreightPlaces,
} from '../services/freight-routing.js';

export const freightRouter = Router();
freightRouter.use(requireAuth);

const pointSchema = z.object({
  latitude: z.number().gte(-90).lte(90),
  longitude: z.number().gte(-180).lte(180),
});

freightRouter.get('/freight/search', async (req: AuthedRequest, res, next) => {
  try {
    const query = z
      .object({
        q: z.string().trim().min(3).max(180),
      })
      .parse(req.query);
    const places = await searchFreightPlaces(query.q);
    res.json({ places });
  } catch (error) {
    next(error);
  }
});

freightRouter.post('/freight/route', async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        query: z.string().trim().min(1).max(180),
        origin: pointSchema,
        destination: pointSchema.optional(),
        destinationLabel: z.string().trim().max(240).optional(),
      })
      .parse(req.body);
    const route = await buildFreightRoute(body);
    res.json({ route });
  } catch (error) {
    next(error);
  }
});
