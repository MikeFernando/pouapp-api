import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { licensePatchFromAppleTransaction } from '../src/services/apple-iap.ts';

describe('apple subscription license', () => {
  it('keeps access until the Apple expiry while the purchase is valid', () => {
    const patch = licensePatchFromAppleTransaction(
      {
        originalTransactionId: '1001',
        productId: 'pouapp.hortifruti.monthly',
        expiresDate: Date.parse('2027-01-24T00:00:00.000Z'),
      },
      new Date('2026-12-24T00:00:00.000Z'),
    );

    assert.equal(patch.status, 'active');
    assert.equal(patch.paidUntil, '2027-01-24T00:00:00.000Z');
  });

  it('closes access when Apple revokes or the period has ended', () => {
    const revoked = licensePatchFromAppleTransaction(
      {
        originalTransactionId: '1001',
        productId: 'pouapp.hortifruti.monthly',
        expiresDate: Date.parse('2027-01-24T00:00:00.000Z'),
        revocationDate: Date.parse('2026-12-20T00:00:00.000Z'),
      },
      new Date('2026-12-24T00:00:00.000Z'),
    );
    const expired = licensePatchFromAppleTransaction(
      {
        originalTransactionId: '1001',
        productId: 'pouapp.hortifruti.monthly',
        expiresDate: Date.parse('2026-12-01T00:00:00.000Z'),
      },
      new Date('2026-12-24T00:00:00.000Z'),
    );

    assert.equal(revoked.status, 'canceled');
    assert.equal(expired.status, 'unpaid');
  });

  it('keeps access through the Apple billing grace period', () => {
    const patch = licensePatchFromAppleTransaction(
      {
        originalTransactionId: '1001',
        productId: 'pouapp.hortifruti.monthly',
        expiresDate: Date.parse('2026-12-20T00:00:00.000Z'),
      },
      new Date('2026-12-24T00:00:00.000Z'),
      Date.parse('2026-12-28T00:00:00.000Z'),
    );

    assert.equal(patch.status, 'active');
    assert.equal(patch.paidUntil, '2026-12-28T00:00:00.000Z');
  });
});
