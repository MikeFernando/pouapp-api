import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { HttpError } from '../middleware/error.js';
import {
  BUSINESS_TYPES,
  configureBusinessProfile,
} from '../services/business-profile.js';
import { store } from '../services/store.js';
import type { BusinessProfile } from '../types/domain.js';

export const businessRouter = Router();

const profileSchema = z.object({
  pixKeyType: z.enum(['cpfCnpj', 'phone', 'email', 'random']),
  pixKey: z.string().min(1),
  receiverName: z.string().min(2),
});

const setupSchema = z.object({
  businessType: z.enum(BUSINESS_TYPES),
});

businessRouter.use(requireAuth);

businessRouter.get('/business/profile', (req: AuthedRequest, res, next) => {
  try {
    const profile = store.profiles.get(req.user!.sub);
    if (!profile) throw new HttpError(404, 'Perfil não encontrado.');
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

businessRouter.put('/business/profile', (req: AuthedRequest, res, next) => {
  try {
    const body = profileSchema.parse(req.body);
    const current = store.profiles.get(req.user!.sub);
    const profile: BusinessProfile = {
      userId: req.user!.sub,
      pixKeyType: body.pixKeyType,
      pixKey: body.pixKey.trim(),
      receiverName: body.receiverName.trim(),
      businessType: current?.businessType,
      setupStatus: current?.setupStatus ?? 'pending',
      suggestedCategories: current?.suggestedCategories ?? [],
      updatedAt: new Date().toISOString(),
    };
    store.profiles.set(profile.userId, profile);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});

businessRouter.put('/business/setup', (req: AuthedRequest, res, next) => {
  try {
    const body = setupSchema.parse(req.body);
    const current = store.profiles.get(req.user!.sub);
    if (!current) throw new HttpError(404, 'Perfil não encontrado.');
    const profile = configureBusinessProfile(current, body.businessType);
    store.profiles.set(profile.userId, profile);
    res.json({ profile });
  } catch (error) {
    next(error);
  }
});
