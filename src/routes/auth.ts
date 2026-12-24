import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { randomBytes, randomUUID } from 'node:crypto';
import { requireLicenseAdmin } from '../middleware/admin.js';
import { HttpError } from '../middleware/error.js';
import { clientIp, requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { authRateLimit, refreshRateLimit } from '../middleware/rate-limit.js';
import {
  issueTokenPair,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../services/auth-tokens.js';
import {
  assertNotLocked,
  clearLoginFailures,
  registerLoginFailure,
} from '../services/login-guard.js';
import { env } from '../config/env.js';
import { BCRYPT_COST, store } from '../services/store.js';
import type { BusinessProfile } from '../types/domain.js';

export const authRouter = Router();

/** Precomputed bcrypt hash used only to keep login timing uniform. */
const DUMMY_PASSWORD_HASH =
  '$2b$12$Se/F6FfPqBuofpWkHMOGaeBQ.gcx4aojgrmGNsqVfSjWMPvTvTmWy';

const strongPasswordSchema = z
  .string()
  .min(8, 'Senha deve ter no mínimo 8 caracteres.')
  .regex(/[A-Za-z]/, 'Senha deve conter pelo menos uma letra.')
  .regex(/[0-9]/, 'Senha deve conter pelo menos um número.');

/** Register uses a single password field — no confirmation required. */
const registerSchema = z
  .object({
    email: z.string().email().transform((value) => value.trim().toLowerCase()),
    password: strongPasswordSchema,
    name: z.string().min(2).max(120).optional(),
    // Older clients may still send these; they are ignored.
    passwordConfirmation: z.string().optional(),
    confirmPassword: z.string().optional(),
  })
  .transform((value) => ({
    email: value.email,
    password: value.password,
    name: value.name,
  }));

/** Login only checks presence — wrong passwords become 401, not 400. */
const loginSchema = z.object({
  email: z.string().email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

authRouter.post('/auth/register', authRateLimit, async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    if (store.findUserByEmail(body.email)) {
      throw new HttpError(409, 'E-mail já cadastrado.');
    }

    const now = new Date().toISOString();
    const user = {
      id: randomUUID(),
      name: body.name?.trim() || body.email.split('@')[0]!,
      email: body.email,
      passwordHash: await bcrypt.hash(body.password, BCRYPT_COST),
      createdAt: now,
      updatedAt: now,
    };
    store.users.set(user.id, user);
    const profile: BusinessProfile = {
      userId: user.id,
      receiverName: user.name,
      setupStatus: 'pending',
      suggestedCategories: [],
      updatedAt: now,
    };
    store.profiles.set(user.id, profile);
    store.ensureLicense(user.id, { trialDays: env.licenseTrialDays });
    // Empty customers; private product catalog for this account only.
    store.provisionTenant(user.id);

    const tokens = issueTokenPair(user.id, user.email);
    res.status(201).json({
      ...tokens,
      user: publicUser(user),
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/auth/login', authRateLimit, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const ip = clientIp(req);
    assertNotLocked(body.email, ip);

    const user = store.findUserByEmail(body.email);
    const hash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const passwordOk = await bcrypt.compare(body.password, hash);

    if (!user || !passwordOk) {
      registerLoginFailure(body.email, ip);
      throw new HttpError(401, 'E-mail ou senha inválidos.');
    }

    clearLoginFailures(body.email, ip);
    const tokens = issueTokenPair(user.id, user.email);
    res.json({
      ...tokens,
      user: publicUser(user),
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/auth/refresh', refreshRateLimit, (req, res, next) => {
  try {
    const body = refreshSchema.parse(req.body);
    const rotated = rotateRefreshToken(body.refreshToken);
    const user = store.users.get(rotated.userId);
    if (!user) {
      throw new HttpError(401, 'Refresh token inválido.');
    }

    res.json({
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      expiresIn: rotated.expiresIn,
      user: publicUser(user),
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/auth/logout', authRateLimit, (req, res, next) => {
  try {
    const body = refreshSchema.partial().parse(req.body ?? {});
    if (body.refreshToken) {
      revokeRefreshToken(body.refreshToken);
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

authRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const user = store.users.get(req.user!.sub);
    if (!user) throw new HttpError(404, 'Usuário não encontrado.');
    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

const updateMeSchema = z.object({
  name: z
    .string()
    .min(2, 'Informe o nome.')
    .max(120)
    .transform((value) => value.trim()),
});

authRouter.delete('/auth/me', requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.sub;
    if (!store.deleteAccount(userId)) {
      throw new HttpError(404, 'Usuário não encontrado.');
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

authRouter.patch('/auth/me', requireAuth, (req: AuthedRequest, res, next) => {
  try {
    const body = updateMeSchema.parse(req.body);
    const user = store.users.get(req.user!.sub);
    if (!user) throw new HttpError(404, 'Usuário não encontrado.');

    user.name = body.name;
    user.updatedAt = new Date().toISOString();
    store.users.set(user.id, user);

    const profile = store.profiles.get(user.id);
    if (profile) {
      profile.receiverName = body.name;
      profile.updatedAt = user.updatedAt;
      store.profiles.set(user.id, profile);
    }

    res.json({ user: publicUser(user) });
  } catch (error) {
    next(error);
  }
});

/**
 * Client taps “Esqueceu a senha?” → WhatsApp reaches you.
 * Then reset here (auto-generates a temporary password if omitted).
 * Header: X-License-Admin-Key
 */
authRouter.put(
  '/admin/password',
  requireLicenseAdmin,
  async (req, res, next) => {
    try {
      const body = z
        .object({
          email: z
            .string()
            .email()
            .transform((value) => value.trim().toLowerCase()),
          newPassword: strongPasswordSchema.optional(),
        })
        .parse(req.body);

      const user = store.findUserByEmail(body.email);
      if (!user) throw new HttpError(404, 'Usuário não encontrado.');

      const temporaryPassword = body.newPassword ?? generateTemporaryPassword();
      user.passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_COST);
      user.updatedAt = new Date().toISOString();
      store.users.set(user.id, user);
      store.revokeAllRefreshForUser(user.id);

      res.json({
        user: publicUser(user),
        temporaryPassword,
        message: 'Senha redefinida. Envie temporaryPassword ao cliente no WhatsApp.',
      });
    } catch (error) {
      next(error);
    }
  },
);

function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(10);
  let out = '';
  for (const byte of bytes) {
    out += alphabet[byte % alphabet.length]!;
  }
  // Guarantee schema: letter + number.
  return `Pou${out}1`;
}

function publicUser(user: { id: string; name: string; email: string }) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}
