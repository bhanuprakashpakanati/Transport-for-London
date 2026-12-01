import {
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isVerifiedOwnerUser,
  OperationType,
} from '../lib/firebase';

export const ALLOWED_SLIDE_IDS = [
  'what',
  'why',
  'how',
  'page_live',
  'page_map',
  'page_history',
  'page_analytics',
  'page_signalbox',
] as const;

export type CanonicalSlideId = (typeof ALLOWED_SLIDE_IDS)[number];

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const SLIDE_SCHEMA_LIMITS = {
  bannerMaxLength: 240,
  releaseTagMinLength: 1,
  releaseTagMaxLength: 40,
  releaseTagPattern: /^[a-zA-Z0-9._\-\s]+$/,
  eyebrowMinLength: 3,
  eyebrowMaxLength: 80,
  titleMinLength: 5,
  titleMaxLength: 160,
  summaryMinLength: 10,
  summaryMaxLength: 600,
  ctaMinLength: 2,
  ctaMaxLength: 48,
  bulletHeadingMinLength: 1,
  bulletHeadingMaxLength: 80,
  bulletTextMinLength: 1,
  bulletTextMaxLength: 240,
  bulletsMinItems: 1,
  bulletsMaxItems: 5,
} as const;

export interface SlideBullet {
  heading: string;
  text: string;
}

export interface ShowcaseMeta {
  bannerText: string;
  releaseTag: string;
  enabled: boolean;
  isPublic: boolean;
  updatedAtIso: string | null;
  updatedByUid: string;
}

export interface SlideOverride {
  slideId: CanonicalSlideId;
  eyebrow: string;
  title: string;
  summary: string;
  ctaLabel: string;
  bullets: SlideBullet[];
  isPublic: boolean;
  updatedAtIso: string | null;
  updatedByUid: string;
}

function timestampToIso(value: unknown): string | null {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as Timestamp).toDate === 'function') {
    try {
      return (value as Timestamp).toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (typeof value === 'string') return value;
  return null;
}

export function isCanonicalSlideId(id: string): id is CanonicalSlideId {
  return (ALLOWED_SLIDE_IDS as readonly string[]).includes(id);
}

export function formatReadableFirestoreError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && parsed.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Daily Firestore free-tier quota exceeded. Quota resets tomorrow; baseline slides remain visible.';
      }
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Permission denied. Sign in with the verified owner Google account to publish slide updates.';
      }
      return parsed.error;
    }
  } catch {
    // not JSON
  }
  return raw;
}

export function subscribeToShowcaseMeta(
  onUpdate: (meta: ShowcaseMeta | null) => void,
  onError?: (readableMessage: string) => void
): () => void {
  const path = 'showcase_meta/current';
  const ref = doc(db, 'showcase_meta', 'current');
  return onSnapshot(
    ref,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      const data = snapshot.data();
      onUpdate({
        bannerText: typeof data.bannerText === 'string' ? data.bannerText : '',
        releaseTag: typeof data.releaseTag === 'string' ? data.releaseTag : 'Live',
        enabled: Boolean(data.enabled),
        isPublic: Boolean(data.isPublic),
        updatedAtIso: timestampToIso(data.updatedAt),
        updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(formatReadableFirestoreError(wrapped));
      }
    }
  );
}

export function subscribeToSlideOverrides(
  onUpdate: (overrides: Record<string, SlideOverride>) => void,
  onError?: (readableMessage: string) => void
): () => void {
  const activeOverrides: Record<string, SlideOverride> = {};
  let disposed = false;

  const emit = () => {
    if (!disposed) {
      onUpdate({ ...activeOverrides });
    }
  };

  const unsubs = ALLOWED_SLIDE_IDS.map((canonicalId) => {
    const path = `slide_overrides/${canonicalId}`;
    const docRef = doc(db, 'slide_overrides', canonicalId);
    return onSnapshot(
      docRef,
      (docSnap) => {
        if (!docSnap.exists()) {
          if (canonicalId in activeOverrides) {
            delete activeOverrides[canonicalId];
            emit();
          }
          return;
        }
        const data = docSnap.data();
        const slideId = typeof data.slideId === 'string' ? data.slideId : docSnap.id;
        if (!isCanonicalSlideId(slideId)) return;
        const rawBullets = Array.isArray(data.bullets) ? data.bullets : [];
        const bullets: SlideBullet[] = rawBullets
          .filter(
            (b): b is { heading: string; text: string } =>
              Boolean(b && typeof b === 'object' && typeof b.heading === 'string' && typeof b.text === 'string')
          )
          .slice(0, SLIDE_SCHEMA_LIMITS.bulletsMaxItems)
          .map((b) => ({
            heading: b.heading.slice(0, SLIDE_SCHEMA_LIMITS.bulletHeadingMaxLength),
            text: b.text.slice(0, SLIDE_SCHEMA_LIMITS.bulletTextMaxLength),
          }));
        if (bullets.length === 0) return;

        activeOverrides[slideId] = {
          slideId,
          eyebrow: typeof data.eyebrow === 'string' ? data.eyebrow : '',
          title: typeof data.title === 'string' ? data.title : '',
          summary: typeof data.summary === 'string' ? data.summary : '',
          ctaLabel: typeof data.ctaLabel === 'string' ? data.ctaLabel : '',
          bullets,
          isPublic: Boolean(data.isPublic),
          updatedAtIso: timestampToIso(data.updatedAt),
          updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : '',
        };
        emit();
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, path);
        } catch (wrapped) {
          onError?.(formatReadableFirestoreError(wrapped));
        }
      }
    );
  });

  emit();

  return () => {
    disposed = true;
    unsubs.forEach((u) => u());
  };
}

export async function saveShowcaseBanner(input: {
  bannerText: string;
  releaseTag: string;
  enabled: boolean;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isVerifiedOwnerUser(currentUser) || !currentUser) {
    throw new Error('Verified owner sign-in is required to update the live showcase banner.');
  }

  const bannerText = input.bannerText.trim().slice(0, SLIDE_SCHEMA_LIMITS.bannerMaxLength);
  const releaseTag = input.releaseTag.trim().slice(0, SLIDE_SCHEMA_LIMITS.releaseTagMaxLength);

  if (
    releaseTag.length < SLIDE_SCHEMA_LIMITS.releaseTagMinLength ||
    !SLIDE_SCHEMA_LIMITS.releaseTagPattern.test(releaseTag)
  ) {
    throw new Error('Release tag must be 1–40 characters using letters, numbers, spaces, dots, or hyphens.');
  }

  const path = 'showcase_meta/current';
  try {
    await setDoc(doc(db, 'showcase_meta', 'current'), {
      bannerText,
      releaseTag,
      enabled: Boolean(input.enabled),
      isPublic: true,
      updatedAt: serverTimestamp(),
      updatedByUid: currentUser.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSlideOverride(input: {
  slideId: CanonicalSlideId;
  eyebrow: string;
  title: string;
  summary: string;
  ctaLabel: string;
  bullets: SlideBullet[];
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isVerifiedOwnerUser(currentUser) || !currentUser) {
    throw new Error('Verified owner sign-in is required to publish slide updates.');
  }
  if (!isCanonicalSlideId(input.slideId)) {
    throw new Error('Invalid slide identifier.');
  }

  const eyebrow = input.eyebrow.trim().slice(0, SLIDE_SCHEMA_LIMITS.eyebrowMaxLength);
  const title = input.title.trim().slice(0, SLIDE_SCHEMA_LIMITS.titleMaxLength);
  const summary = input.summary.trim().slice(0, SLIDE_SCHEMA_LIMITS.summaryMaxLength);
  const ctaLabel = input.ctaLabel.trim().slice(0, SLIDE_SCHEMA_LIMITS.ctaMaxLength);
  const bullets = input.bullets
    .map((b) => ({
      heading: b.heading.trim().slice(0, SLIDE_SCHEMA_LIMITS.bulletHeadingMaxLength),
      text: b.text.trim().slice(0, SLIDE_SCHEMA_LIMITS.bulletTextMaxLength),
    }))
    .filter((b) => b.heading.length > 0 && b.text.length > 0)
    .slice(0, SLIDE_SCHEMA_LIMITS.bulletsMaxItems);

  if (eyebrow.length < SLIDE_SCHEMA_LIMITS.eyebrowMinLength) {
    throw new Error('Slide eyebrow must be at least 3 characters.');
  }
  if (title.length < SLIDE_SCHEMA_LIMITS.titleMinLength) {
    throw new Error('Slide title must be at least 5 characters.');
  }
  if (summary.length < SLIDE_SCHEMA_LIMITS.summaryMinLength) {
    throw new Error('Slide summary must be at least 10 characters.');
  }
  if (ctaLabel.length < SLIDE_SCHEMA_LIMITS.ctaMinLength) {
    throw new Error('Slide CTA label must be at least 2 characters.');
  }
  if (bullets.length < SLIDE_SCHEMA_LIMITS.bulletsMinItems) {
    throw new Error('Include at least 1 slide highlight card.');
  }

  const path = `slide_overrides/${input.slideId}`;
  try {
    await setDoc(doc(db, 'slide_overrides', input.slideId), {
      slideId: input.slideId,
      eyebrow,
      title,
      summary,
      ctaLabel,
      bullets,
      isPublic: true,
      updatedAt: serverTimestamp(),
      updatedByUid: currentUser.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resetSlideOverride(slideId: CanonicalSlideId): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isVerifiedOwnerUser(currentUser)) {
    throw new Error('Verified owner sign-in is required to reset slide overrides.');
  }
  if (!isCanonicalSlideId(slideId)) {
    throw new Error('Invalid slide identifier.');
  }
  const path = `slide_overrides/${slideId}`;
  try {
    await deleteDoc(doc(db, 'slide_overrides', slideId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
