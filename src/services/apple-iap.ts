import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Environment,
  SignedDataVerifier,
  VerificationException,
  VerificationStatus,
  type JWSRenewalInfoDecodedPayload,
  type JWSTransactionDecodedPayload,
  type ResponseBodyV2DecodedPayload,
} from '@apple/app-store-server-library';
import { env } from '../config/env.js';
import { HttpError } from '../middleware/error.js';
import type { License, LicenseStatus } from '../types/domain.js';
import { store } from './store.js';

const certDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../certs',
);

export type AppleTransaction = {
  originalTransactionId: string;
  productId: string;
  expiresDate: number;
  revocationDate?: number;
  appAccountToken?: string;
};

export function licensePatchFromAppleTransaction(
  transaction: AppleTransaction,
  at = new Date(),
  gracePeriodExpiresDate?: number,
): Pick<License, 'status' | 'paidUntil'> {
  const revoked = transaction.revocationDate != null;
  const graceUntil =
    !revoked &&
    gracePeriodExpiresDate != null &&
    gracePeriodExpiresDate > transaction.expiresDate
      ? gracePeriodExpiresDate
      : transaction.expiresDate;
  const expiresAt = new Date(graceUntil).toISOString();
  const stillPaid = !revoked && graceUntil >= at.getTime();
  const status: LicenseStatus = stillPaid ? 'active' : revoked ? 'canceled' : 'unpaid';
  return { status, paidUntil: expiresAt };
}

export function assertAppleProduct(productId: string) {
  if (!env.appleSubscriptionProductIds.includes(productId)) {
    throw new HttpError(400, 'Produto de assinatura inválido.');
  }
}

export async function verifyAppleTransaction(
  signedTransaction: string,
): Promise<AppleTransaction> {
  const decoded = await decodeWithEnvironments((verifier) =>
    verifier.verifyAndDecodeTransaction(signedTransaction),
  );
  return normalizeTransaction(decoded);
}

export async function verifyAppleNotification(
  signedPayload: string,
): Promise<ResponseBodyV2DecodedPayload> {
  return decodeWithEnvironments((verifier) =>
    verifier.verifyAndDecodeNotification(signedPayload),
  );
}

export async function verifyAppleRenewalInfo(
  signedRenewalInfo: string,
): Promise<JWSRenewalInfoDecodedPayload> {
  return decodeWithEnvironments((verifier) =>
    verifier.verifyAndDecodeRenewalInfo(signedRenewalInfo),
  );
}

export async function applyAppleTransactionToUser(
  userId: string,
  transaction: AppleTransaction,
  gracePeriodExpiresDate?: number,
): Promise<License> {
  assertAppleProduct(transaction.productId);
  const owner = store.findLicenseByAppleOriginalTransactionId(
    transaction.originalTransactionId,
  );
  if (owner && owner.userId !== userId) {
    throw new HttpError(
      409,
      'Esta assinatura da Apple já está ligada a outra conta.',
    );
  }

  const patch = licensePatchFromAppleTransaction(
    transaction,
    new Date(),
    gracePeriodExpiresDate,
  );
  return store.setLicense(userId, {
    ...patch,
    appleOriginalTransactionId: transaction.originalTransactionId,
    appleProductId: transaction.productId,
  });
}

export async function applyAppleNotification(
  payload: ResponseBodyV2DecodedPayload,
): Promise<void> {
  const signedTransaction = payload.data?.signedTransactionInfo;
  if (!signedTransaction) return;

  const transaction = await verifyAppleTransaction(signedTransaction);
  let gracePeriodExpiresDate: number | undefined;
  if (payload.data?.signedRenewalInfo) {
    const renewal = await verifyAppleRenewalInfo(payload.data.signedRenewalInfo);
    gracePeriodExpiresDate = renewal.gracePeriodExpiresDate;
  }
  const userId =
    transaction.appAccountToken && store.users.has(transaction.appAccountToken)
      ? transaction.appAccountToken
      : store.findLicenseByAppleOriginalTransactionId(
          transaction.originalTransactionId,
        )?.userId;

  if (!userId) {
    console.warn('[apple] notification without a linked account', {
      originalTransactionId: transaction.originalTransactionId,
      type: payload.notificationType,
    });
    return;
  }

  await applyAppleTransactionToUser(
    userId,
    transaction,
    gracePeriodExpiresDate,
  );
}

function normalizeTransaction(
  decoded: JWSTransactionDecodedPayload,
): AppleTransaction {
  if (
    !decoded.originalTransactionId ||
    !decoded.productId ||
    decoded.expiresDate == null
  ) {
    throw new HttpError(400, 'Compra da Apple incompleta.');
  }
  if (decoded.bundleId && decoded.bundleId !== env.appleBundleId) {
    throw new HttpError(400, 'Compra da Apple incompleta.');
  }
  return {
    originalTransactionId: decoded.originalTransactionId,
    productId: decoded.productId,
    expiresDate: decoded.expiresDate,
    revocationDate: decoded.revocationDate,
    appAccountToken: decoded.appAccountToken,
  };
}

async function decodeWithEnvironments<T>(
  decode: (verifier: SignedDataVerifier) => Promise<T>,
): Promise<T> {
  const errors: unknown[] = [];
  for (const verifier of verifiers()) {
    try {
      return await decode(verifier);
    } catch (error) {
      errors.push(error);
      if (
        error instanceof VerificationException &&
        error.status === VerificationStatus.INVALID_ENVIRONMENT
      ) {
        continue;
      }
    }
  }
  console.warn('[apple] signed data rejected', errors[0]);
  throw new HttpError(400, 'Não foi possível confirmar a compra com a Apple.');
}

let cachedVerifiers: SignedDataVerifier[] | undefined;

function verifiers(): SignedDataVerifier[] {
  if (cachedVerifiers) return cachedVerifiers;
  const roots = [
    readFileSync(path.join(certDir, 'AppleRootCA-G3.cer')),
    readFileSync(path.join(certDir, 'AppleRootCA-G2.cer')),
  ];
  const list = [
    new SignedDataVerifier(
      roots,
      env.nodeEnv === 'production',
      Environment.SANDBOX,
      env.appleBundleId,
    ),
  ];
  if (env.appleAppId) {
    list.push(
      new SignedDataVerifier(
        roots,
        env.nodeEnv === 'production',
        Environment.PRODUCTION,
        env.appleBundleId,
        env.appleAppId,
      ),
    );
  }
  if (env.appleAllowXcodeTransactions) {
    list.push(
      new SignedDataVerifier(
        roots,
        false,
        Environment.XCODE,
        env.appleBundleId,
      ),
    );
  }
  cachedVerifiers = list;
  return list;
}
