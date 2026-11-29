import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 65_000,
      connectionTimeoutMillis: 30_000,
      allowExitOnIdle: false,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const msg = err?.message || '';
      if (
        msg.includes('Connection terminated unexpectedly') ||
        err?.code === 'ECONNRESET' ||
        err?.code === '57P01'
      ) {
        console.warn('Idle SQL pool connection recycled:', msg);
        return;
      }
      console.warn('SQL pool client notice:', msg);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

export function isTransientDbError(error: unknown): boolean {
  let cur: unknown = error;
  for (let depth = 0; depth < 4 && cur; depth++) {
    const err = cur as { message?: string; code?: string; cause?: unknown };
    const msg = (err.message || '').toLowerCase();
    const code = err.code || '';
    if (
      msg.includes('timeout exceeded when trying to connect') ||
      msg.includes('connection terminated unexpectedly') ||
      msg.includes('cannot acquire') ||
      msg.includes('the database system is starting up') ||
      msg.includes('sorry, too many clients') ||
      code === 'ECONNRESET' ||
      code === 'ECONNREFUSED' ||
      code === 'ETIMEDOUT' ||
      code === '57P01' ||
      code === '57P03' ||
      code === '53300'
    ) {
      return true;
    }
    cur = err.cause;
  }
  return false;
}

export async function withDbRetry<T>(
  fn: () => Promise<T>,
  label: string = 'db operation',
  maxRetries: number = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= maxRetries || !isTransientDbError(error)) {
        throw error;
      }
      const delayMs = 600 * Math.pow(2, attempt);
      console.warn(
        `Transient SQL error during ${label} (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${delayMs}ms:`,
        error instanceof Error ? error.message : error
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

let inFlightWarmup: Promise<boolean> | null = null;

export async function warmUpDatabase(): Promise<boolean> {
  if (inFlightWarmup) return inFlightWarmup;
  inFlightWarmup = (async () => {
    try {
      await withDbRetry(() => pool.query('SELECT 1'), 'database warmup', 3);
      return true;
    } catch (err) {
      console.warn(
        'Database warmup warning (will retry lazily on next request):',
        err instanceof Error ? err.message : err
      );
      return false;
    } finally {
      inFlightWarmup = null;
    }
  })();
  return inFlightWarmup;
}

