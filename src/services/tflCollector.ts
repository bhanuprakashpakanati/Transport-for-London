import crypto from 'crypto';
import {
  extractLondonCalendarParts,
  normalizeDisruptionRows,
  normalizeLineName,
  normalizeStatusRows,
  type ServerDisruptionItem,
  type ServerLineStatusItem,
  type ServerStatusSnapshot,
} from '../../tflServerAnalytics.ts';
import {
  getExistingSnapshotCountFromDb,
  recordIngestionRunToDb,
  upsertDisruptionsToDb,
  upsertSnapshotsToDb,
} from '../db/warehouse.ts';

const TFL_PUBLIC_STATUS_URL = 'https://api.tfl.gov.uk/Line/Mode/tube/Status?detail=true';
const APPS_SCRIPT_BASE_URL =
  process.env.TUBE_FEED_URL ||
  'https://script.google.com/macros/s/AKfycbwJsdPXbMRdK-dihdzvGKDIbJQ4CSQok-ocsv9MqSL5qnc6Qm-GCu_bo2MpMpl7eUJZ/exec';

export interface PollRunMemoryEntry {
  startedAt: string;
  finishedAt: string;
  source: string;
  status: 'ok' | 'error';
  recordsWritten: number;
  fetchMs: number;
  errorMessage: string | null;
}

interface TflRawLine {
  id?: string;
  name?: string;
  modified?: string;
  lineStatuses?: Array<{
    statusSeverity?: number;
    statusSeverityDescription?: string;
    reason?: string;
    disruption?: {
      category?: string;
      categoryDescription?: string;
      description?: string;
      closureText?: string;
      created?: string;
    };
    validityPeriods?: Array<{ fromDate?: string; toDate?: string }>;
  }>;
}

class TflCollectorService {
  private isPolling = false;
  private backfillAttempted = false;
  private lastKnownLineStatus = new Map<string, string>();
  private activeDisruptionStartMs = new Map<string, number>();

  public lastSuccessfulPullUtc: string | null = null;
  public newestSnapshotUtc: string | null = null;
  public pollSuccessCount = 0;
  public pollFailureCount = 0;
  public recentRuns: PollRunMemoryEntry[] = [];

  private pushRun(entry: PollRunMemoryEntry) {
    this.recentRuns = [entry, ...this.recentRuns].slice(0, 30);
    if (entry.status === 'ok') {
      this.pollSuccessCount++;
      this.lastSuccessfulPullUtc = entry.finishedAt;
    } else {
      this.pollFailureCount++;
    }
  }

  public async pollLiveTflToPostgres(): Promise<{
    liveLines: ServerLineStatusItem[];
    written: number;
  }> {
    if (this.isPolling) {
      return { liveLines: [], written: 0 };
    }
    this.isPolling = true;
    const startedAt = new Date();
    const startMs = Date.now();

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      let liveLines: ServerLineStatusItem[] = [];
      let sourceUsed = 'tfl_public_api';

      try {
        const res = await fetch(TFL_PUBLIC_STATUS_URL, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`TfL API HTTP ${res.status}`);
        const raw = (await res.json()) as TflRawLine[];
        if (!Array.isArray(raw) || raw.length === 0) {
          throw new Error('TfL API returned empty array');
        }

        const nowIso = startedAt.toISOString();
        liveLines = raw.map((item) => {
          const statuses = Array.isArray(item.lineStatuses) ? item.lineStatuses : [];
          // Pick worst severity (lower statusSeverity = more severe in TfL API, except 10 = Good Service)
          const sorted = [...statuses].sort(
            (a, b) => (a.statusSeverity ?? 10) - (b.statusSeverity ?? 10)
          );
          const primary = sorted[0];
          const lineName = normalizeLineName(item.name || item.id || 'Unknown');
          const statusDesc = primary?.statusSeverityDescription || 'Good Service';
          const reason = (
            primary?.reason ||
            primary?.disruption?.description ||
            primary?.disruption?.closureText ||
            ''
          ).trim();
          const statusSince = primary?.validityPeriods?.[0]?.fromDate || primary?.disruption?.created || '';
          return {
            line: lineName,
            status: statusDesc,
            severity: primary?.statusSeverity ?? 10,
            reason,
            disruptionCategory: primary?.disruption?.category || '',
            closureText: primary?.disruption?.closureText || '',
            statusSince,
            updated: nowIso,
          };
        });
      } catch (tflErr) {
        // Fallback to Apps Script live feed if direct TfL fails
        sourceUsed = 'apps_script_fallback';
        const fallbackRes = await fetch(APPS_SCRIPT_BASE_URL, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!fallbackRes.ok) {
          throw new Error(
            `TfL & fallback failed (${tflErr instanceof Error ? tflErr.message : tflErr})`
          );
        }
        const fallbackJson = (await fallbackRes.json()) as Array<Record<string, unknown>>;
        const nowIso = startedAt.toISOString();
        liveLines = fallbackJson.map((it) => ({
          line: normalizeLineName(String(it.line || it.name || '')),
          status: String(it.status || 'Unknown').trim(),
          severity: it.severity as number | undefined,
          reason: String(it.reason || '').trim(),
          disruptionCategory: String(it.disruptionCategory || '').trim(),
          closureText: String(it.closureText || '').trim(),
          updated: String(it.updated || nowIso),
        }));
      } finally {
        clearTimeout(timeout);
      }

      // Build minute snapshot key so 1 poll per minute deduplicates cleanly
      const minuteIso = startedAt.toISOString().slice(0, 16);
      const snapshotId = crypto.createHash('sha256').update(minuteIso).digest('hex').slice(0, 8);
      const cal = extractLondonCalendarParts(startedAt.toISOString());

      let recordsWritten = 0;
      if (cal && liveLines.length > 0) {
        const statuses: Record<string, string> = {};
        const reasonMap = new Map<string, string>();
        for (const l of liveLines) {
          statuses[l.line] = l.status;
          if (l.reason) reasonMap.set(`${snapshotId}:${l.line}`, l.reason);
        }

        const snapshot: ServerStatusSnapshot = {
          snapshotId,
          ...cal,
          statuses,
        };

        // Detect status transitions vs previous poll
        const transitions: ServerDisruptionItem[] = [];
        for (const l of liveLines) {
          const prevStatus = this.lastKnownLineStatus.get(l.line);
          const isNowGood = l.status.toLowerCase().includes('good');
          const wasGood = prevStatus ? prevStatus.toLowerCase().includes('good') : true;

          if (prevStatus !== undefined && prevStatus !== l.status) {
            let eventType: 'started' | 'changed' | 'resolved' = 'changed';
            let durationMinutes: number | null = null;

            if (wasGood && !isNowGood) {
              eventType = 'started';
              this.activeDisruptionStartMs.set(l.line, cal.timestampMs);
            } else if (!wasGood && isNowGood) {
              eventType = 'resolved';
              const startTs = this.activeDisruptionStartMs.get(l.line);
              if (startTs) {
                durationMinutes = Math.max(1, Math.round((cal.timestampMs - startTs) / 60000));
                this.activeDisruptionStartMs.delete(l.line);
              }
            } else if (!wasGood && !isNowGood) {
              eventType = 'changed';
            }

            transitions.push({
              id: `${snapshotId}-${l.line}-${eventType}-${cal.timestampMs}`,
              snapshotId,
              ...cal,
              line: l.line,
              event: eventType,
              status: l.status,
              severityCode: typeof l.severity === 'number' ? l.severity : null,
              reason: l.reason || '',
              disruptionCategory: l.disruptionCategory || 'RealTime',
              disruptionDescription: l.reason || '',
              closureText: l.closureText || '',
              statusSinceUtc: l.statusSince || '',
              durationMinutes,
            });
          }
          this.lastKnownLineStatus.set(l.line, l.status);
        }

        const writtenSnaps = await upsertSnapshotsToDb([snapshot], sourceUsed, reasonMap);
        const writtenDis = await upsertDisruptionsToDb(transitions);
        recordsWritten = writtenSnaps + writtenDis;
        this.newestSnapshotUtc = cal.timestampUtc;
      }

      const finishedAt = new Date();
      const fetchMs = Date.now() - startMs;
      const runEntry: PollRunMemoryEntry = {
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        source: sourceUsed,
        status: 'ok',
        recordsWritten,
        fetchMs,
        errorMessage: null,
      };
      this.pushRun(runEntry);
      await recordIngestionRunToDb({
        startedAt,
        finishedAt,
        source: sourceUsed,
        status: 'ok',
        recordsWritten,
        fetchMs,
      });

      return { liveLines, written: recordsWritten };
    } catch (error) {
      const finishedAt = new Date();
      const fetchMs = Date.now() - startMs;
      const errMsg = error instanceof Error ? error.message : String(error);
      this.pushRun({
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        source: 'tfl_public_api',
        status: 'error',
        recordsWritten: 0,
        fetchMs,
        errorMessage: errMsg,
      });
      await recordIngestionRunToDb({
        startedAt,
        finishedAt,
        source: 'tfl_public_api',
        status: 'error',
        recordsWritten: 0,
        fetchMs,
        errorMessage: errMsg,
      });
      return { liveLines: [], written: 0 };
    } finally {
      this.isPolling = false;
    }
  }

  public async backfillHistoricalArchiveToPostgres(force: boolean = false): Promise<{
    snapshotsWritten: number;
    disruptionsWritten: number;
    skipped: boolean;
  }> {
    if (this.backfillAttempted && !force) {
      return { snapshotsWritten: 0, disruptionsWritten: 0, skipped: true };
    }
    this.backfillAttempted = true;

    const startedAt = new Date();
    const startMs = Date.now();
    try {
      const existingCount = await getExistingSnapshotCountFromDb();
      if (existingCount > 500 && !force) {
        return { snapshotsWritten: 0, disruptionsWritten: 0, skipped: true };
      }

      const [statusRes, disruptionsRes] = await Promise.all([
        fetch(`${APPS_SCRIPT_BASE_URL}?status=3650`, { cache: 'no-store' }),
        fetch(`${APPS_SCRIPT_BASE_URL}?disruptions=3650`, { cache: 'no-store' }),
      ]);

      const rawStatus = statusRes.ok ? await statusRes.json() : [];
      const rawDisruptions = disruptionsRes.ok ? await disruptionsRes.json() : [];

      const snapshots = Array.isArray(rawStatus) ? normalizeStatusRows(rawStatus) : [];
      const disruptions = Array.isArray(rawDisruptions) ? normalizeDisruptionRows(rawDisruptions) : [];

      const snapshotsWritten = await upsertSnapshotsToDb(snapshots, 'sheets_backfill');
      const disruptionsWritten = await upsertDisruptionsToDb(disruptions);

      if (snapshots.length > 0) {
        const latest = snapshots[snapshots.length - 1];
        if (!this.newestSnapshotUtc || latest.timestampUtc > this.newestSnapshotUtc) {
          this.newestSnapshotUtc = latest.timestampUtc;
        }
      }

      const finishedAt = new Date();
      await recordIngestionRunToDb({
        startedAt,
        finishedAt,
        source: 'sheets_backfill',
        status: 'ok',
        recordsWritten: snapshotsWritten + disruptionsWritten,
        fetchMs: Date.now() - startMs,
      });

      return { snapshotsWritten, disruptionsWritten, skipped: false };
    } catch (error) {
      const finishedAt = new Date();
      const errMsg = error instanceof Error ? error.message : String(error);
      await recordIngestionRunToDb({
        startedAt,
        finishedAt,
        source: 'sheets_backfill',
        status: 'error',
        recordsWritten: 0,
        fetchMs: Date.now() - startMs,
        errorMessage: errMsg,
      });
      throw new Error('Historical archive backfill failed.', { cause: error });
    }
  }
}

export const tflCollector = new TflCollectorService();
