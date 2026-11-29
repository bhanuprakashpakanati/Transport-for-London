import { db, withDbRetry } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await withDbRetry(
      () =>
        db
          .insert(users)
          .values({
            uid,
            email,
            displayName: displayName || null,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: {
              email,
              displayName: displayName || null,
            },
          })
          .returning(),
      'getOrCreateUser'
    );

    return result[0];
  } catch (error) {
    console.error('Failed to sync user record:', error);
    throw new Error('Failed to verify user account.', { cause: error });
  }
}
