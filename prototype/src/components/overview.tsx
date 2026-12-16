import { Fragment, useEffect, useState } from 'react';
import type { PortfolioSnapshot, StreamSnapshot } from '../domain/types';
import {
  compareStreams,
  coverageLabel,
  displayState,
  signalsOf,
  triageCompare,
} from '../domain/portfolio';
import { evidenceFor, isIncompleteExecution } from './triage';
import {
  formatAgeShort,
  formatDay,
  formatFull,
  formatInt,
  formatPp,
  formatRate,
  formatSignedPp,
  formatTime,
  formatWhen,
} from '../domain/format';
import { LOCALES, isAppLocale } from '../i18n/intl';
import { useI18n } from '../i18n/provider';
import { t } from '../i18n/t';
import { RP_BASE_URL } from '../data/api';
import { buildFullTabUrl, isEmbeddedInRp } from '../data/rpEntry';
import { projectHref, streamHref, type Filters, type GroupBy } from '../state/route';
import {
  capturePortfolioReturnState,
  shouldCaptureNavigationClick,
  uninvestigatedFailuresTarget,
} from '../state/portfolioReturn';
import { ExternalLink, Icon, RunningDot, Sparkline, StateLabel } from './primitives';

// ------------------------------------------------------------------ top bar

export function TopBar({
  snapshot,
  refreshing,
  onRefresh,
  theme,
  onToggleTheme,
}: {
  snapshot: PortfolioSnapshot | null;
  refreshing: boolean;
  onRefresh: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  now: Date;
}) {
  const v = snapshot?.viewer;
  const rawName = (v?.displayName || v?.login || '').trim();
  const initials = rawName
    ? rawName
        .split(/[\s._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('')
    : '';
  const embedded = isEmbeddedInRp();
  const rpUrl = snapshot?.rpBaseUrl ?? RP_BASE_URL;

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <div className="brand-group">
          <a className="brand" href="#/" aria-label={t('topbar.home')}>
            <span className="brand-mark" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 11v4.5M9 7v8.5M14 3v12.5" />
              </svg>
            </span>
            <span className="brand__name">{t('topbar.brand')}</span>
          </a>
          <a
            className="brand-host"
            href={rpUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`ReportPortal ${t('link.opensRp')}`}
          >
            <span>ReportPortal</span>
            <Icon name="external" size={11} />
          </a>
        </div>
        <div className="topbar__right">
          {snapshot?.dataSource === 'demo' && (
            <span className="demo-badge" title={t('topbar.demoTitle')}>
              {t('topbar.demo')}
            </span>
          )}
          {snapshot?.dataSource === 'live' && (
            <span className="live-badge" title={t('topbar.liveTitle', { version: snapshot.rpVersion })}>
              {t('topbar.live')}
            </span>
          )}
          {snapshot && (
            <span
              className="snapshot-meta"
              title={t('topbar.snapshotTitle', { when: formatFull(snapshot.collectedAt), version: snapshot.rpVersion })}
            >
              <Icon name="clock" size={13} />
              <span>
                {t('topbar.captured')}{' '}
                <time className="num" dateTime={snapshot.collectedAt.toISOString()}>
                  {formatDay(snapshot.collectedAt)} · {formatTime(snapshot.collectedAt)}
                </time>
              </span>
            </span>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label={refreshing ? t('topbar.refreshing') : t('topbar.refresh')}
            title={t('topbar.refresh')}
          >
            <Icon name="refresh" size={15} className={refreshing ? 'spin' : undefined} />
          </button>
          <LanguageSelect />
          {embedded && (
            <a
              className="btn btn--sm fullview-link"
              href={buildFullTabUrl()}
              target="_blank"
              rel="noopener noreferrer"
              title={t('topbar.openFullViewTitle')}
            >
              {t('topbar.openFullView')}
              <Icon name="external" size={12} />
            </a>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? t('topbar.themeToLight') : t('topbar.themeToDark')}
            title={t('topbar.theme')}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
          </button>
          {v && initials && (
            <span className="avatar" title={t('topbar.viewer', { name: v.displayName || v.login, login: v.login })}>
              {initials}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

/**
 * Language selector: a native <select> (keyboard, screen reader and touch behaviour for free),
 * labelled with each language's own name so a reader can always find theirs.
 */
export function LanguageSelect() {
  const { locale, setLocale } = useI18n();
  return (
    <label className="lang" title={t('lang.label')}>
      <Icon name="globe" size={14} />
      <span className="visually-hidden">{t('lang.label')}</span>
      <select value={locale} onChange={(e) => isAppLocale(e.target.value) && setLocale(e.target.value)}>
        {LOCALES.map((l) => (
          <option key={l.code} value={l.code} lang={l.htmlLang}>
            {l.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={12} className="lang__chev" />
    </label>
  );
}

// ------------------------------------------------------------------ shared helpers

/** Native ReportPortal launch status, rendered in the active language; the value itself is never translated. */
export const statusWord = (status: string) => t(`status.${status}`);

export function runningProgressText(s: StreamSnapshot): string {
  const r = s.running!;
  return r.expected ? `${formatInt(r.executed)}/~${formatInt(r.expected)}` : formatInt(r.executed);
}

// ------------------------------------------------------------------ shared-zero change bar helpers (UX 5)

export type StreamChangeVisualKind =
  | 'negative'
  | 'positive'
  | 'zero'
  | 'overdue'
  | 'interrupted'
  | 'incomplete'
  | 'no-result'
  | 'unavailable'
  | 'no-baseline';

export interface StreamChangeVisual {
  kind: StreamChangeVisualKind;
  pp: number | null;
  approximate: boolean;
  /** Bar extent as percentage of half-track (0..50) when numeric non-zero; 0 otherwise. */
  halfWidthPct: number;
}

/**
 * Computes a clean symmetric shared-zero scale (±maxPp) across visible comparable streams
 * so every row in the Streams table plots pass-rate deltas against the exact same zero axis.
 */
export function computeChangeAxisMaxPp(streams: readonly StreamSnapshot[]): number {
  let maxAbs = 0;
  for (const s of streams) {
    const sig = signalsOf(s);
    if (
      sig.reporting === 'counted' &&
      s.previous &&
      s.changePp !== null &&
      (s.changeConfidence === 'normal' || s.changeConfidence === 'low')
    ) {
      maxAbs = Math.max(maxAbs, Math.abs(s.changePp));
    }
  }
  if (maxAbs <= 5) return 5;
  if (maxAbs <= 10) return 10;
  if (maxAbs <= 20) return 20;
  return Math.min(100, Math.ceil(maxAbs / 10) * 10);
}

/**
 * Classifies how a stream's change cell should render on the shared-zero axis:
 * - Zero change (`|pp| < 0.05` on a counted comparable stream) plots explicitly at 0 (`zero`).
 * - Overdue, interrupted/incomplete, no-result, unavailable, and no-baseline streams NEVER
 *   plot at 0 — each gets its own non-numeric pattern and reason label.
 */
export function classifyStreamChangeCell(s: StreamSnapshot, axisMaxPp: number): StreamChangeVisual {
  const sig = signalsOf(s);
  if (sig.reporting === 'unavailable') {
    return { kind: 'unavailable', pp: null, approximate: false, halfWidthPct: 0 };
  }
  if (sig.reporting === 'overdue') {
    return { kind: 'overdue', pp: null, approximate: false, halfWidthPct: 0 };
  }
  if (sig.reporting === 'incomplete') {
    return {
      kind: sig.execution === 'interrupted' ? 'interrupted' : 'incomplete',
      pp: null,
      approximate: false,
      halfWidthPct: 0,
    };
  }
  if (sig.reporting === 'no-result') {
    return { kind: 'no-result', pp: null, approximate: false, halfWidthPct: 0 };
  }
  const hasDelta = Boolean(s.previous) && s.changePp !== null && (s.changeConfidence === 'normal' || s.changeConfidence === 'low');
  if (!hasDelta) {
    return { kind: 'no-baseline', pp: null, approximate: false, halfWidthPct: 0 };
  }
  const ppVal = s.changePp!;
  const approximate = s.changeConfidence === 'low';
  if (Math.abs(ppVal) < 0.05) {
    return { kind: 'zero', pp: 0, approximate, halfWidthPct: 0 };
  }
  const denom = Math.max(1, axisMaxPp);
  const halfWidthPct = Math.min(50, (Math.abs(ppVal) / denom) * 50);
  return {
    kind: ppVal < 0 ? 'negative' : 'positive',
    pp: ppVal,
    approximate,
    halfWidthPct,
  };
}

// ------------------------------------------------------------------ stream row (shared by Projects expand & Streams view)

export function StreamTableRow({
  s,
  snapshot,
  now,
  child = false,
  showProject = false,
  showSpark = false,
  axisMaxPp = 20,
}: {
  s: StreamSnapshot;
  snapshot: PortfolioSnapshot;
  now: Date;
  child?: boolean;
  showProject?: boolean;
  showSpark?: boolean;
  axisMaxPp?: number;
}) {
  const sig = signalsOf(s);
  const st = displayState(s);
  const l = s.latest;
  const isCounted = sig.reporting === 'counted';
  const isOverdue = sig.reporting === 'overdue';
  const isUnavailable = sig.reporting === 'unavailable';
  const isIncomplete = sig.reporting === 'incomplete';
  const isNoResult = sig.reporting === 'no-result';
  const ev = evidenceFor(s, snapshot);
  const tiTarget = uninvestigatedFailuresTarget(s);
  const tiRowControlId = `portfolio-ti-row-${s.key}`;
  const detailRowControlId = `portfolio-detail-row-${s.key}`;
  const interruptedRowControlId = `portfolio-interrupted-row-${s.key}`;
  const detailHref = streamHref(s.config.project, s.config.id);
  const interruptedCompareHref =
    sig.execution === 'interrupted' && l
      ? projectHref(s.config.project, 'compare', {
          scope: `stream:${s.config.id}`,
          cand: String(l.launchId),
          ...(s.previous ? { base: String(s.previous.launchId) } : {}),
        })
      : null;
  const changeVis = classifyStreamChangeCell(s, axisMaxPp);

  // Test quality cell (DI-01, DI-03, DI-04)
  let qualityMeta: JSX.Element;
  let qualityMain: JSX.Element;
  if (isCounted && l) {
    qualityMeta = (
      <div className="table-meta">
        {l.counts.failed > 0
          ? t('latest.failedOf', { failed: l.counts.failed, total: l.counts.total })
          : t('comparison.streamCountedCases', { cases: l.counts.total })}
      </div>
    );
    qualityMain = (
      <div className="table-quality-main">
        <span className={`table-main num${l.counts.failed > 0 ? ' tone-attention-num' : ''}`}>{formatRate(l.passRate)}</span>
        {showSpark && s.history.length >= 2 && <Sparkline s={s} width={64} height={18} />}
      </div>
    );
  } else if (isOverdue) {
    // DI-04: lead with Overdue exclusion label, label historical rate explicitly in muted non-green style.
    qualityMeta = (
      <div className="table-meta">
        <span className="pill-overdue">{t('coverage.overdue.label')}</span>
      </div>
    );
    qualityMain = (
      <div className="table-historical num">
        {l && !isIncompleteExecution(l) && l.passRate !== null
          ? t('comparison.lastKnownRate', { rate: formatRate(l.passRate) })
          : '—'}
        {l && l.counts.failed > 0 && (
          <span className="table-meta"> · {t('latest.failedOf', { failed: l.counts.failed, total: l.counts.total })}</span>
        )}
      </div>
    );
  } else if (isIncomplete && l) {
    // DI-03: lead with Incomplete run, withhold numeric pass rate, show partial counts.
    qualityMeta = (
      <div className="table-meta">
        <span className="pill-incomplete">{t('coverage.incomplete.label')}</span>
      </div>
    );
    const partialText =
      l.counts.total === 0
        ? t('impact.noCases')
        : s.previous
          ? t('comparison.partialOf', { ran: l.counts.total, expected: s.previous.counts.total })
          : t('comparison.partialRan', { ran: l.counts.total });
    qualityMain = (
      <div className="table-quality-main">
        <span className="table-main muted">—</span>
        <span className="table-meta num">{partialText}</span>
      </div>
    );
  } else if (isUnavailable) {
    // DI-01: No current result + subordinate dated last-known rate if available.
    qualityMeta = (
      <div className="table-meta">
        {t('coverage.unavailable.label')} · HTTP {s.unavailable!.httpStatus}
      </div>
    );
    qualityMain = (
      <div>
        <div className="table-main muted">{t('pq.none')}</div>
        {l && !isIncompleteExecution(l) && l.passRate !== null && (
          <div className="table-meta num">
            {t('comparison.lastKnownRate', { rate: formatRate(l.passRate) })}
            {s.unavailable?.lastGoodAt ? ` · ${formatWhen(s.unavailable.lastGoodAt, now)}` : ''}
          </div>
        )}
      </div>
    );
  } else {
    // no-result
    qualityMeta = <div className="table-meta">{t('coverage.no-result.label')}</div>;
    qualityMain = (
      <div>
        <div className="table-main muted">—</div>
        {s.excluded.length > 0 && (
          <div className="table-meta">{t('impact.noResultExcluded', { excluded: s.excluded.length })}</div>
        )}
      </div>
    );
  }

  // Execution reliability cell (DI-01, DI-03, DI-04, DI-05)
  let execCell: JSX.Element;
  if (isUnavailable) {
    execCell = <span className="muted is-italic">{t('pe.unknown')}</span>;
  } else if (sig.execution) {
    execCell = (
      <div>
        <span className={`exec-issue-text${sig.execution === 'setup-failure' ? ' tone-attention' : ' tone-critical'}`}>
          {t(`sigfilter.${sig.execution}`)}
        </span>
        {sig.execution === 'interrupted' && l && (
          <div className="table-meta num">
            {s.previous
              ? t('comparison.partialOf', { ran: l.counts.total, expected: s.previous.counts.total })
              : t('comparison.partialRan', { ran: l.counts.total })}
          </div>
        )}
      </div>
    );
  } else if (isOverdue) {
    // DI-04: overdue execution is historical, never confirmed current problem-free.
    execCell = (
      <div>
        <span className="muted">{t('comparison.execNotCurrent')}</span>
        <div className="table-meta">{t('comparison.execOverdueLastKnown')}</div>
      </div>
    );
  } else if (isNoResult || !l) {
    execCell = <span className="muted">{t('pe.none')}</span>;
  } else {
    execCell = <span>{t('pe.ok')}</span>;
  }

  // Reporting confidence cell
  const freshnessText =
    !isUnavailable && l
      ? `${t(`fresh.${s.freshness.state}`)}${s.freshness.ageMinutes !== null ? ` · ${formatAgeShort(s.freshness.ageMinutes)}` : ''}`
      : null;

  return (
    <tr className={`drow${child ? ' child' : ''} drow--${st.toLowerCase()}`}>
      <th scope="row">
        <div className="row-title">
          {showProject && <span className="row-project">{s.config.project}</span>}
          <span className="stream-name">{s.config.name}</span>
          <span className="env">{s.config.environment}</span>
        </div>
        <div className="table-meta row-meta-line">
          <StateLabel state={st} />
          <span aria-hidden="true">·</span>
          <span className="row-team">{t('team.name', { team: s.config.team })}</span>
        </div>
      </th>
      <td>
        {qualityMeta}
        {qualityMain}
      </td>
      <td>
        <div>{execCell}</div>
        {s.running && (
          <div className="table-meta table-running">
            <RunningDot label={t('running.inProgress')} />
            <span>{t('comparison.execRunningSnapshot', { progress: runningProgressText(s) })}</span>
          </div>
        )}
      </td>
      <td>
        <div className={`reporting-cell-status${isCounted ? '' : ' table-main'}`}>
          <i className={`mark mark--xs cov-seg--${sig.reporting}`} data-cov-bucket={sig.reporting} aria-hidden="true" />
          <span>{t(coverageLabel(sig.reporting))}</span>
        </div>
        {freshnessText && <div className="table-meta num">{freshnessText}</div>}
      </td>
      <td
        className={`table-change num${changeVis.kind === 'negative' ? ' negative' : changeVis.kind === 'positive' ? ' positive' : ''}`}
        data-testid="stream-change-cell"
        data-change-kind={changeVis.kind}
        data-delta-pp={changeVis.pp !== null ? changeVis.pp.toFixed(1) : ''}
        data-axis-max-pp={String(axisMaxPp)}
      >
        <div className="change-cell-stack">
          <div className="change-cell-val">
            {changeVis.kind === 'zero' ? (
              <span
                className={changeVis.approximate ? 'delta--low' : 'change-zero-val'}
                title={
                  changeVis.approximate
                    ? t('delta.approxTitle', { from: s.previous?.counts.total ?? 0, to: s.latest?.counts.total ?? 0 })
                    : t('comparison.changeUnchangedTip')
                }
              >
                {changeVis.approximate ? `≈ ${formatPp(0, 1)}` : formatPp(0, 1)}
              </span>
            ) : changeVis.kind === 'negative' || changeVis.kind === 'positive' ? (
              changeVis.approximate ? (
                <span
                  className="delta--low"
                  title={t('delta.approxTitle', { from: s.previous?.counts.total ?? 0, to: s.latest?.counts.total ?? 0 })}
                >
                  ≈ {formatSignedPp(changeVis.pp!, 1)}
                </span>
              ) : (
                <span>{formatSignedPp(changeVis.pp!, 1)}</span>
              )
            ) : changeVis.kind === 'overdue' ? (
              <span className="change-gap-lbl is-overdue">{t('comparison.changeGap.overdue')}</span>
            ) : changeVis.kind === 'interrupted' ? (
              <span className="change-gap-lbl is-interrupted">{t('comparison.changeGap.interrupted')}</span>
            ) : changeVis.kind === 'incomplete' ? (
              <span className="change-gap-lbl is-incomplete">{t('comparison.changeGap.incomplete')}</span>
            ) : changeVis.kind === 'no-result' ? (
              <span className="change-gap-lbl is-no-result">{t('comparison.changeGap.noResult')}</span>
            ) : changeVis.kind === 'unavailable' ? (
              <span className="change-gap-lbl is-unavailable">{t('comparison.changeGap.unavailable')}</span>
            ) : (
              <span className="muted" title={t('comparison.changeNoBaselineTip')}>
                —
              </span>
            )}
          </div>
          <div
            className={`change-bar-track is-${changeVis.kind}${changeVis.approximate ? ' is-approx' : ''}`}
            aria-hidden="true"
            title={
              changeVis.kind === 'zero'
                ? t('comparison.changeUnchangedTip')
                : changeVis.kind === 'negative' || changeVis.kind === 'positive'
                  ? `${formatSignedPp(changeVis.pp!, 1)} (±${axisMaxPp} pp)`
                  : changeVis.kind === 'no-baseline'
                    ? t('comparison.changeNoBaselineTip')
                    : t(coverageLabel(sig.reporting))
            }
          >
            {(changeVis.kind === 'negative' || changeVis.kind === 'positive' || changeVis.kind === 'zero') && (
              <span className="change-bar-zero" data-axis-zero="true" />
            )}
            {changeVis.kind === 'negative' && (
              <span
                className="change-bar-fill is-neg"
                data-testid="change-bar-fill"
                style={{ right: '50%', width: `${changeVis.halfWidthPct.toFixed(2)}%` }}
              />
            )}
            {changeVis.kind === 'positive' && (
              <span
                className="change-bar-fill is-pos"
                data-testid="change-bar-fill"
                style={{ left: '50%', width: `${changeVis.halfWidthPct.toFixed(2)}%` }}
              />
            )}
            {changeVis.kind === 'zero' && <span className="change-bar-dot" />}
            {changeVis.kind !== 'negative' &&
              changeVis.kind !== 'positive' &&
              changeVis.kind !== 'zero' && (
                <span className={`change-bar-pattern is-${changeVis.kind}`} />
              )}
          </div>
          {(changeVis.kind === 'negative' || changeVis.kind === 'positive' || changeVis.kind === 'zero') && s.previous && (
            <div className="table-meta change-basis-meta num" title={t('delta.vsPrevious', { id: s.previous.launchId })}>
              {t('pf.brief.vsBaseline', { id: s.previous.launchId })} · {formatRate(s.previous.passRate)}
            </div>
          )}
        </div>
      </td>
      <td className="evidence-cell">
        <div className="evidence-links">
          {tiTarget && (
            <a
              id={tiRowControlId}
              className="ti-action-link"
              href={tiTarget.href}
              data-testid={`investigate-ti-row-${s.config.id}`}
              onClick={(e) => {
                if (!shouldCaptureNavigationClick(e)) return;
                capturePortfolioReturnState(tiTarget.project, tiRowControlId, undefined, {
                  targetStreamId: s.config.id,
                  targetHref: tiTarget.href,
                });
              }}
            >
              {t('pf.action.investigateTiShort', { n: tiTarget.count })}
            </a>
          )}
          {interruptedCompareHref && (
            <a
              id={interruptedRowControlId}
              className="ti-action-link ti-action-link--exec"
              href={interruptedCompareHref}
              data-testid={`inspect-interrupted-row-${s.config.id}`}
              onClick={(e) => {
                if (!shouldCaptureNavigationClick(e)) return;
                capturePortfolioReturnState(s.config.project, interruptedRowControlId, undefined, {
                  targetStreamId: s.config.id,
                  targetHref: interruptedCompareHref,
                });
              }}
            >
              {t('pf.brief.inspectInterrupted')}
            </a>
          )}
          {ev.runId !== null && (
            <ExternalLink className="run-link" href={ev.href} title={t(ev.caption)}>
              {t(ev.linkLabel)}
            </ExternalLink>
          )}
          <a
            id={detailRowControlId}
            className="detail-link"
            href={detailHref}
            data-testid={`stream-detail-row-${s.config.id}`}
            onClick={(e) => {
              if (!shouldCaptureNavigationClick(e)) return;
              capturePortfolioReturnState(s.config.project, detailRowControlId, undefined, {
                targetStreamId: s.config.id,
                targetHref: detailHref,
              });
            }}
          >
            {t('cx.streamDetail')}
          </a>
        </div>
      </td>
    </tr>
  );
}

// ------------------------------------------------------------------ streams comparison table

interface Group {
  key: string;
  title: string;
  items: StreamSnapshot[];
}

function buildGroups(streams: StreamSnapshot[], group: GroupBy, sort: Filters['sort']): Group[] {
  const cmp = compareStreams(sort);
  if (group === 'none') return [{ key: 'all', title: '', items: [...streams].sort(cmp) }];
  const map = new Map<string, StreamSnapshot[]>();
  for (const s of streams) {
    const k = group === 'project' ? s.config.project : s.config.team;
    map.set(k, [...(map.get(k) ?? []), s]);
  }
  const groups: Group[] = [...map.entries()].map(([k, items]) => ({
    key: k,
    title: k,
    items: [...items].sort(cmp),
  }));
  return groups.sort((a, b) =>
    sort === 'name'
      ? a.title.localeCompare(b.title)
      : sort === 'priority'
        ? triageCompare(a.items[0], b.items[0]) || a.title.localeCompare(b.title)
        : cmp(a.items[0], b.items[0]) || a.title.localeCompare(b.title),
  );
}

export function PortfolioMatrix({
  streams,
  group,
  sort,
  now,
  snapshot,
  onClearFilters,
  onClearScope,
}: {
  streams: StreamSnapshot[];
  group: GroupBy;
  sort: Filters['sort'];
  now: Date;
  snapshot: PortfolioSnapshot;
  compact?: boolean;
  onClearFilters?: () => void;
  onClearScope?: () => void;
}) {
  const groups = buildGroups(streams, group, sort);
  const axisMaxPp = computeChangeAxisMaxPp(streams);
  const hasNumericChange = streams.some((s) => {
    const k = classifyStreamChangeCell(s, axisMaxPp).kind;
    return k === 'negative' || k === 'positive' || k === 'zero';
  });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => setCollapsed(new Set()), [group]);

  const toggle = (k: string) =>
    setCollapsed((c) => {
      const n = new Set(c);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  if (streams.length === 0) {
    return (
      <div className="matrix-empty">
        <p>{t('comparison.empty')}</p>
        {onClearFilters ? (
          <button type="button" className="btn btn--sm" onClick={onClearFilters}>
            {t('comparison.clearTable')}
          </button>
        ) : onClearScope ? (
          <button type="button" className="btn btn--sm" onClick={onClearScope}>
            {t('scope.clear')}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={t('matrix.caption')}>
      <table className="dtable">
        <caption className="visually-hidden">{t('matrix.caption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('comparison.col.streamEnv')}</th>
            <th scope="col">{t('signal.quality.title')}</th>
            <th scope="col">{t('signal.execution.title')}</th>
            <th scope="col">{t('signal.reporting.title')}</th>
            <th scope="col">
              <div className="change-axis-hdr">
                <span>{t('comparison.col.likeForLike')}</span>
                {hasNumericChange && (
                  <span className="change-axis-scale num" data-testid="change-axis-scale">
                    −{axisMaxPp} · 0 · +{axisMaxPp}
                  </span>
                )}
              </div>
            </th>
            <th scope="col">{t('comparison.col.evidence')}</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const isCollapsed = collapsed.has(g.key);
            return (
              <Fragment key={g.key}>
                {g.title && (
                  <tr className="table-group">
                    <th scope="rowgroup" colSpan={6}>
                      <button
                        type="button"
                        className="group-toggle"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggle(g.key)}
                      >
                        <Icon name="chevron" size={13} className={isCollapsed ? 'rot-90' : undefined} />
                        <span>
                          {group === 'team' ? t('team.name', { team: g.title }) : g.title}
                        </span>
                        <span className="table-group__count num">
                          · {t('comparison.visibleStreams', { n: g.items.length })}
                        </span>
                      </button>
                    </th>
                  </tr>
                )}
                {!isCollapsed &&
                  g.items.map((s) => (
                    <StreamTableRow
                      key={s.key}
                      s={s}
                      snapshot={snapshot}
                      now={now}
                      showProject={group !== 'project'}
                      showSpark
                      axisMaxPp={axisMaxPp}
                    />
                  ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
