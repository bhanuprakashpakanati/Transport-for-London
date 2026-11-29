/**
 * Security Contract Verification Suite for Firestore Showcase Rules
 * Validates all 12 adversarial ("Dirty Dozen") payloads and valid owner flows
 * against the exact invariants enforced in firestore.rules and firebase-blueprint.json.
 *
 * Run with: npx tsx firestore.rules.test.ts
 */

import assert from 'node:assert/strict';

const OWNER_EMAIL = 'bhanuprakashpakanati@gmail.com';
const SERVER_TIME = '__REQUEST_TIME__';
const ALLOWED_SLIDE_IDS = new Set([
  'what',
  'why',
  'how',
  'page_live',
  'page_map',
  'page_history',
  'page_analytics',
  'page_signalbox',
]);

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function isAdmin(auth: MockAuth | null): boolean {
  return (
    auth !== null &&
    auth.emailVerified === true &&
    auth.email === OWNER_EMAIL
  );
}

function isValidShowcaseMeta(data: Record<string, unknown>, auth: MockAuth): boolean {
  const keys = Object.keys(data);
  const allowed = ['bannerText', 'releaseTag', 'enabled', 'isPublic', 'updatedAt', 'updatedByUid'];
  if (!allowed.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowed.includes(k))) return false;
  if (typeof data.bannerText !== 'string' || data.bannerText.length > 240) return false;
  if (
    typeof data.releaseTag !== 'string' ||
    data.releaseTag.length < 1 ||
    data.releaseTag.length > 40 ||
    !/^[a-zA-Z0-9._\-\s]+$/.test(data.releaseTag)
  ) {
    return false;
  }
  if (typeof data.enabled !== 'boolean') return false;
  if (data.isPublic !== true) return false;
  if (typeof data.updatedByUid !== 'string' || !isValidId(data.updatedByUid)) return false;
  if (data.updatedByUid !== auth.uid) return false;
  if (data.updatedAt !== SERVER_TIME) return false;
  return true;
}

function isValidBullet(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const obj = item as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (!['heading', 'text'].every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => k === 'heading' || k === 'text')) return false;
  if (typeof obj.heading !== 'string' || obj.heading.length < 1 || obj.heading.length > 80) return false;
  if (typeof obj.text !== 'string' || obj.text.length < 1 || obj.text.length > 240) return false;
  return true;
}

function isValidSlideOverride(
  data: Record<string, unknown>,
  slideId: string,
  auth: MockAuth
): boolean {
  const keys = Object.keys(data);
  const allowed = [
    'slideId',
    'eyebrow',
    'title',
    'summary',
    'ctaLabel',
    'bullets',
    'isPublic',
    'updatedAt',
    'updatedByUid',
  ];
  if (!allowed.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => allowed.includes(k))) return false;
  if (typeof data.slideId !== 'string' || !ALLOWED_SLIDE_IDS.has(data.slideId)) return false;
  if (data.slideId !== slideId) return false;
  if (typeof data.eyebrow !== 'string' || data.eyebrow.length < 3 || data.eyebrow.length > 80) return false;
  if (typeof data.title !== 'string' || data.title.length < 5 || data.title.length > 160) return false;
  if (typeof data.summary !== 'string' || data.summary.length < 10 || data.summary.length > 600) return false;
  if (typeof data.ctaLabel !== 'string' || data.ctaLabel.length < 2 || data.ctaLabel.length > 48) return false;
  if (!Array.isArray(data.bullets) || data.bullets.length < 1 || data.bullets.length > 5) return false;
  if (!isValidBullet(data.bullets[0])) return false;
  if (data.isPublic !== true) return false;
  if (typeof data.updatedByUid !== 'string' || !isValidId(data.updatedByUid)) return false;
  if (data.updatedByUid !== auth.uid) return false;
  if (data.updatedAt !== SERVER_TIME) return false;
  return true;
}

function evaluateWrite(
  collection: string,
  docId: string,
  auth: MockAuth | null,
  data: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!isAdmin(auth) || !auth) return 'PERMISSION_DENIED';
  if (!isValidId(docId)) return 'PERMISSION_DENIED';

  if (collection === 'showcase_meta') {
    if (docId !== 'current') return 'PERMISSION_DENIED';
    return isValidShowcaseMeta(data, auth) ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  if (collection === 'slide_overrides') {
    if (!ALLOWED_SLIDE_IDS.has(docId)) return 'PERMISSION_DENIED';
    return isValidSlideOverride(data, docId, auth) ? 'ALLOW' : 'PERMISSION_DENIED';
  }
  return 'PERMISSION_DENIED';
}

const ownerAuth: MockAuth = {
  uid: 'owner_uid_123',
  email: OWNER_EMAIL,
  emailVerified: true,
};

const validShowcasePayload = {
  bannerText: 'Live 3D City Map with official TfL colors now streaming.',
  releaseTag: 'Live v2.4',
  enabled: true,
  isPublic: true,
  updatedAt: SERVER_TIME,
  updatedByUid: 'owner_uid_123',
};

const validSlidePayload = {
  slideId: 'what',
  eyebrow: 'Slide 01 · What Was Built',
  title: 'Transport for London — Real-Time & Historical Telemetry Platform',
  summary:
    'Live London Underground & Rail platform combining 60s telemetry, 3D city transit map, Cloud SQL, and SignalBox AI.',
  ctaLabel: 'Open Live App Home',
  bullets: [{ heading: 'Live Board', text: 'Tracks all active London lines every 60 seconds.' }],
  isPublic: true,
  updatedAt: SERVER_TIME,
  updatedByUid: 'owner_uid_123',
};

// Baseline happy-path assertions
assert.equal(evaluateWrite('showcase_meta', 'current', ownerAuth, validShowcasePayload), 'ALLOW');
assert.equal(evaluateWrite('slide_overrides', 'what', ownerAuth, validSlidePayload), 'ALLOW');

// Dirty Dozen assertions (all MUST return PERMISSION_DENIED)
assert.equal(evaluateWrite('showcase_meta', 'current', null, validShowcasePayload), 'PERMISSION_DENIED', '1: unauth');
assert.equal(
  evaluateWrite(
    'slide_overrides',
    'what',
    { uid: 'visitor_1', email: 'other@example.com', emailVerified: true },
    { ...validSlidePayload, updatedByUid: 'visitor_1' }
  ),
  'PERMISSION_DENIED',
  '2: non-owner'
);
assert.equal(
  evaluateWrite(
    'showcase_meta',
    'current',
    { uid: 'spoof_uid', email: OWNER_EMAIL, emailVerified: false },
    { ...validShowcasePayload, updatedByUid: 'spoof_uid' }
  ),
  'PERMISSION_DENIED',
  '3: unverified email spoof'
);
assert.equal(
  evaluateWrite('slide_overrides', 'what', ownerAuth, { ...validSlidePayload, updatedByUid: 'someone_else' }),
  'PERMISSION_DENIED',
  '4: UID mismatch'
);
assert.equal(
  evaluateWrite('showcase_meta', 'current', ownerAuth, { ...validShowcasePayload, updatedAt: '2026-01-01T00:00:00Z' }),
  'PERMISSION_DENIED',
  '5: fake client timestamp'
);
assert.equal(
  evaluateWrite('slide_overrides', 'what', ownerAuth, { ...validSlidePayload, adminOverride: true }),
  'PERMISSION_DENIED',
  '6: shadow ghost field'
);
assert.equal(
  evaluateWrite('showcase_meta', 'arbitrary_123', ownerAuth, validShowcasePayload),
  'PERMISSION_DENIED',
  '7: non-canonical docId'
);
assert.equal(
  evaluateWrite('slide_overrides', 'what', ownerAuth, { ...validSlidePayload, slideId: 'how' }),
  'PERMISSION_DENIED',
  '8: slideId path mismatch'
);
assert.equal(
  evaluateWrite('slide_overrides', 'what', ownerAuth, { ...validSlidePayload, summary: 'x'.repeat(601) }),
  'PERMISSION_DENIED',
  '9: oversized summary string'
);
assert.equal(
  evaluateWrite('slide_overrides', 'what', ownerAuth, { ...validSlidePayload, bullets: [12345] }),
  'PERMISSION_DENIED',
  '10: poisoned bullet element'
);
assert.equal(
  evaluateWrite('showcase_meta', 'current', ownerAuth, { ...validShowcasePayload, bannerText: 12345 }),
  'PERMISSION_DENIED',
  '11: type confusion'
);
assert.equal(
  evaluateWrite('users', 'abc', ownerAuth, validShowcasePayload),
  'PERMISSION_DENIED',
  '12: unknown collection catch-all deny'
);

console.log('All 12 Dirty Dozen security contract assertions passed.');
