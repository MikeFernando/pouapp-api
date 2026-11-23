import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  configureBusinessProfile,
  normalizeBusinessProfile,
  suggestionsFor,
} from '../src/services/business-profile.ts';
import type { BusinessProfile } from '../src/types/domain.ts';

describe('business profile setup', () => {
  it('treats a profile without setup status as a legacy hortifruti business', () => {
    const normalized = normalizeBusinessProfile({
      userId: 'legacy',
      receiverName: 'Hortifruti da Ana',
      pixKey: '11988887777',
      pixKeyType: 'phone',
      updatedAt: '2026-11-10T00:00:00.000Z',
    });

    assert.equal(normalized.setupStatus, 'configured');
    assert.equal(normalized.businessType, 'hortifruti');
    assert.equal(normalized.receiverName, 'Hortifruti da Ana');
    assert.equal(normalized.pixKey, '11988887777');
    assert.ok((normalized.suggestedCategories ?? []).length > 0);
  });

  it('keeps a new account pending when the type is still empty', () => {
    const normalized = normalizeBusinessProfile({
      userId: 'new',
      receiverName: 'Ana',
      setupStatus: 'pending',
      updatedAt: '2026-11-15T00:00:00.000Z',
    });

    assert.equal(normalized.setupStatus, 'pending');
    assert.equal(normalized.businessType, undefined);
    assert.deepEqual(normalized.suggestedCategories, []);
  });

  it('does not turn an unknown status into a new pending account', () => {
    const normalized = normalizeBusinessProfile({
      userId: 'old',
      setupStatus: '' as BusinessProfile['setupStatus'],
      updatedAt: '2026-11-10T00:00:00.000Z',
    });

    assert.equal(normalized.setupStatus, 'configured');
    assert.equal(normalized.businessType, 'hortifruti');
  });

  it('replaces category suggestions with the same ids when setup is saved again', () => {
    const created = normalizeBusinessProfile({
      userId: 'new',
      setupStatus: 'pending',
      updatedAt: '2026-11-15T00:00:00.000Z',
    });
    const first = configureBusinessProfile(created, 'grocery', '2026-11-15T01:00:00.000Z');
    const second = configureBusinessProfile(first, 'grocery', '2026-11-15T02:00:00.000Z');
    const ids = (second.suggestedCategories ?? []).map((item) => item.id);

    assert.deepEqual(
      ids,
      (first.suggestedCategories ?? []).map((item) => item.id),
    );
    assert.deepEqual(ids, suggestionsFor('grocery').map((item) => item.id));
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(second.receiverName, created.receiverName);
    assert.equal(second.setupStatus, 'configured');
  });
});
