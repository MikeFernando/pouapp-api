import { Router, type Request, type Response } from 'express';
import { HttpError } from '../middleware/error.js';
import {
  applyAppleNotification,
  verifyAppleNotification,
} from '../services/apple-iap.js';

export const appleWebhookRouter = Router();

/** App Store Server Notifications V2. Apple posts { signedPayload }. */
appleWebhookRouter.post('/', async (req: Request, res: Response) => {
  try {
    const signedPayload = req.body?.signedPayload;
    if (typeof signedPayload !== 'string' || signedPayload.length < 20) {
      res.status(400).json({ error: 'Aviso da Apple inválido.' });
      return;
    }
    const payload = await verifyAppleNotification(signedPayload);
    await applyAppleNotification(payload);
    res.json({ received: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Aviso da Apple inválido.';
    console.error('[apple webhook]', message);
    const status = error instanceof HttpError ? error.status : 500;
    res.status(status).json({ error: message });
  }
});
