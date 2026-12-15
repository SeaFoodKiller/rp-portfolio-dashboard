/**
 * Diagnostic Firewall Track layout & consecutive missing-date grouping (Round 2 Defect 3: F1, J1).
 *
 * Groups adjacent missing report dates into expandable chronological spans while preserving
 * individual timeline anchor coordinates and one-click access to every missing date and
 * diagnostic launch (interrupted, ad hoc, debug, excluded).
 */
import type { ProjectLaunchSummary, ReportingGapInfo } from '../domain/projectTypes';

export type DiagnosticEventKind = 'gap' | 'interrupted' | 'adhoc' | 'debug' | 'excluded';

export interface DiagnosticAnchorDot {
  key: string;
  groupKey: string;
  trueX: number;
  ts: number;
  kind: DiagnosticEventKind;
}

export type DiagnosticTrackItem =
  | {
      kind: 'gap-group';
      key: string;
      gaps: ReportingGapInfo[];
      startDate: string;
      endDate: string;
      minX: number;
      maxX: number;
      ts: number;
      dotKeys: string[];
    }
  | {
      kind: 'gap';
      key: string;
      gap: ReportingGapInfo;
      trueX: number;
      ts: number;
      dotKeys: string[];
    }
  | {
      kind: 'launch';
      key: string;
      launch: ProjectLaunchSummary;
      diagKind: Exclude<DiagnosticEventKind, 'gap'>;
      trueX: number;
      ts: number;
      dotKeys: string[];
    };

export interface DiagnosticTrackModel {
  anchorDots: DiagnosticAnchorDot[];
  items: DiagnosticTrackItem[];
}

function calendarDayNumber(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
}

function areConsecutiveCalendarDates(aDate: string, bDate: string): boolean {
  const aDay = calendarDayNumber(aDate);
  const bDay = calendarDayNumber(bDate);
  if (aDay === null || bDay === null) return false;
  return bDay - aDay >= 0 && bDay - aDay <= 1;
}

/**
 * Builds chronological timeline dots and non-overlapping track items.
 * Consecutive missing dates (with no diagnostic launch chronologically between them)
 * collapse into an expandable `gap-group` item when count >= 2, while every individual
 * date retains its own anchor dot and direct inspection entry.
 */
export function buildDiagnosticTrack(params: {
  gaps: readonly ReportingGapInfo[];
  diagnostics: readonly ProjectLaunchSummary[];
  xForTs: (ts: number) => number;
}): DiagnosticTrackModel {
  const { gaps, diagnostics, xForTs } = params;

  type RawEvent =
    | { type: 'gap'; ts: number; trueX: number; gap: ReportingGapInfo }
    | { type: 'launch'; ts: number; trueX: number; launch: ProjectLaunchSummary; diagKind: Exclude<DiagnosticEventKind, 'gap'> };

  const raw: RawEvent[] = [];
  for (const gap of gaps) {
    const ts = Date.parse(gap.expectedAt) || Date.parse(`${gap.date}T12:00:00Z`) || 0;
    raw.push({ type: 'gap', ts, trueX: xForTs(ts), gap });
  }
  for (const launch of diagnostics) {
    const ts = Date.parse(launch.endTime ?? launch.startTime) || 0;
    const diagKind: Exclude<DiagnosticEventKind, 'gap'> = launch.diagnosticKind ?? 'excluded';
    raw.push({ type: 'launch', ts, trueX: xForTs(ts), launch, diagKind });
  }

  raw.sort((a, b) => a.ts - b.ts || a.trueX - b.trueX);

  const items: DiagnosticTrackItem[] = [];
  const anchorDots: DiagnosticAnchorDot[] = [];

  let i = 0;
  while (i < raw.length) {
    const cur = raw[i];
    if (cur.type === 'launch') {
      const key = `diag:${cur.launch.launchId}`;
      items.push({
        kind: 'launch',
        key,
        launch: cur.launch,
        diagKind: cur.diagKind,
        trueX: cur.trueX,
        ts: cur.ts,
        dotKeys: [key],
      });
      anchorDots.push({
        key,
        groupKey: key,
        trueX: cur.trueX,
        ts: cur.ts,
        kind: cur.diagKind,
      });
      i += 1;
      continue;
    }

    // Collect contiguous consecutive missing dates not separated by a diagnostic launch
    const run: Array<Extract<RawEvent, { type: 'gap' }>> = [cur];
    let j = i + 1;
    while (j < raw.length) {
      const nxt = raw[j];
      if (nxt.type !== 'gap') break;
      const prevGap = run[run.length - 1].gap;
      if (!areConsecutiveCalendarDates(prevGap.date, nxt.gap.date)) break;
      run.push(nxt);
      j += 1;
    }

    if (run.length >= 2) {
      const first = run[0];
      const last = run[run.length - 1];
      const groupKey = `gap-group:${first.gap.date}:${last.gap.date}:${run.length}`;
      const xs = run.map((r) => r.trueX);
      const dotKeys = run.map((r) => r.gap.gapId);
      items.push({
        kind: 'gap-group',
        key: groupKey,
        gaps: run.map((r) => r.gap),
        startDate: first.gap.date,
        endDate: last.gap.date,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        ts: first.ts,
        dotKeys,
      });
      for (const r of run) {
        anchorDots.push({
          key: r.gap.gapId,
          groupKey,
          trueX: r.trueX,
          ts: r.ts,
          kind: 'gap',
        });
      }
    } else {
      const key = cur.gap.gapId;
      items.push({
        kind: 'gap',
        key,
        gap: cur.gap,
        trueX: cur.trueX,
        ts: cur.ts,
        dotKeys: [key],
      });
      anchorDots.push({
        key,
        groupKey: key,
        trueX: cur.trueX,
        ts: cur.ts,
        kind: 'gap',
      });
    }
    i = j;
  }

  return { anchorDots, items };
}
