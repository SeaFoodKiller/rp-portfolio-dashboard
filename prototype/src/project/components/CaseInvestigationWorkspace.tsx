/**
 * Project A — Focused Evidence-First Single-Case Investigation Workspace
 *
 * Replaces cramped narrow-drawer reading inside the Failures workspace with a full-width,
 * evidence-first canvas while keeping Project Chrome, Context Ribbon, active filters,
 * cross-page queue stepping (`Prev`/`Next` & `K`/`J`), `Esc` focus restoration, and
 * user-initiated opt-in into Dual-Case Side-by-Side Verification (`Pin & compare`).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  EnrichedLeafItem,
  ItemEvidenceDto,
  ProjectOverviewDto,
} from '../../domain/projectTypes';
import { launchUrl, testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink } from '../../components/primitives';
import { formatCohortTileShort, formatLeafStatus } from '../i18nFormat';
import { fmtDurationMs, fmtShortDate, fmtShortDateTime, hasDistinctRawName } from '../state';
import {
  formatEvidenceLogsText,
  formatLogTimestamp,
  formatViewerTimeZoneBadge,
  parsePrimaryErrorSummary,
  shortTrailingNumericHint,
  splitCodeRefLocation,
} from '../searchLogic';
import {
  DEFAULT_VISIBLE_HISTORY_RUNS,
  isEditableKeyTarget,
  selectRecentHistoryEntries,
  type CaseNavEntry,
} from './EvidenceInspector';
import { isMatchingPaneEvidence, type CaseRef, type PaneLoadState } from '../caseWorkspaceState';

export interface CaseInvestigationWorkspaceProps {
  overview: ProjectOverviewDto;
  target: CaseRef;
  pane: PaneLoadState;
  navList: readonly CaseNavEntry[];
  /** Total items in the run's active pool (e.g. all failures in the launch) for queue context display. */
  totalPoolCount: number;
  /** Optional live snapshot of the target item from `visibleItems` / `allItems`. */
  itemSnapshot?: EnrichedLeafItem | null;
  /** True when the currently inspected item is no longer present in `visibleItems` after a filter change. */
  sourceOutsideFilter?: boolean;
  onBackToList: () => void;
  onNavigateCase: (entry: CaseNavEntry) => void;
  onEnterDualCompare: (pinned: CaseRef) => void;
  onRetry: () => void;
  onCancelLoad: () => void;
  onFullComparePair: (baseId: number, candId: number, originCase: CaseRef) => void;
  onClearAllFilters?: () => void;
  /** Optional explicit IANA timezone override (defaults to viewer browser timezone). */
  timeZone?: string;
}

const LOG_PREVIEW_LINE_LIMIT = 18;

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    return true;
  } catch {
    return false;
  }
}

export function CaseInvestigationWorkspace(props: CaseInvestigationWorkspaceProps) {
  const {
    overview,
    target,
    pane,
    navList,
    totalPoolCount,
    itemSnapshot = null,
    sourceOutsideFilter = false,
    onBackToList,
    onNavigateCase,
    onEnterDualCompare,
    onRetry,
    onCancelLoad,
    onFullComparePair,
    onClearAllFilters,
    timeZone,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [logsCopied, setLogsCopied] = useState(false);
  const [idCopied, setIdCopied] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [boundaryNote, setBoundaryNote] = useState<'start' | 'end' | null>(null);

  // Strict physical-identity guard (`launchId:itemId`) against stale or out-of-order responses
  const matchedEvidence: ItemEvidenceDto | null = isMatchingPaneEvidence(target, pane.evidence)
    ? pane.evidence
    : null;

  const currentNavIndex = useMemo(
    () => navList.findIndex((e) => e.launchId === target.launchId && e.itemId === target.itemId),
    [navList, target.launchId, target.itemId],
  );
  const hasNav = currentNavIndex >= 0 && navList.length > 0;
  const canPrev = hasNav && currentNavIndex > 0;
  const canNext = hasNav && currentNavIndex < navList.length - 1;

  // Reset per-case ephemeral UI flags and move focus gently to heading when target changes
  useEffect(() => {
    setLogsCopied(false);
    setIdCopied(false);
    setHistoryExpanded(false);
    setLogsExpanded(false);
    setBoundaryNote(null);
    titleRef.current?.focus({ preventScroll: true });
  }, [target.launchId, target.itemId]);

  const stepCase = (delta: -1 | 1) => {
    if (!hasNav) return;
    const nextIdx = currentNavIndex + delta;
    if (nextIdx < 0) {
      setBoundaryNote('start');
      return;
    }
    if (nextIdx >= navList.length) {
      setBoundaryNote('end');
      return;
    }
    setBoundaryNote(null);
    onNavigateCase(navList[nextIdx]);
  };

  // J / K queue stepping + Esc back to list (strict editable, IME, modifier, and modal guards)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Do not intercept keys when a modal <dialog> (e.g. Execution Search or Diagnostic drawer) is open
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        if (isEditableKeyTarget(e.target)) return;
        e.preventDefault();
        onBackToList();
        return;
      }
      if (isEditableKeyTarget(e.target)) return;
      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        stepCase(1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        stepCase(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const displayName =
    matchedEvidence?.item.displayName ??
    itemSnapshot?.displayName ??
    target.label ??
    `#${target.itemId}`;
  const rawName = matchedEvidence?.item.name ?? itemSnapshot?.name ?? null;
  const testCaseId =
    matchedEvidence?.item.testCaseId ??
    itemSnapshot?.testCaseId ??
    target.testCaseId ??
    null;
  const codeRefRaw = matchedEvidence?.item.codeRef ?? itemSnapshot?.codeRef ?? null;
  const codeRefParts = splitCodeRefLocation(codeRefRaw);
  const numericHint = shortTrailingNumericHint(testCaseId);
  const status = matchedEvidence?.item.status ?? itemSnapshot?.status ?? null;
  const defect = matchedEvidence?.item.defect ?? itemSnapshot?.defect ?? null;
  const startTime = matchedEvidence?.item.startTime ?? itemSnapshot?.startTime ?? null;
  const tzBadge = formatViewerTimeZoneBadge(timeZone, startTime);

  const primaryError = useMemo(() => {
    if (!matchedEvidence) return null;
    const parsed = parsePrimaryErrorSummary(matchedEvidence.logs, matchedEvidence.item.defect?.comment);
    return parsed.headline ? parsed : null;
  }, [matchedEvidence]);

  // Measure total rendered lines across log entries so long traces can expand/collapse cleanly
  const logStats = useMemo(() => {
    if (!matchedEvidence || matchedEvidence.logs.length === 0) {
      return { totalLines: 0, needsToggle: false };
    }
    let totalLines = 0;
    for (const l of matchedEvidence.logs) {
      totalLines += (l.message ?? '').split(/\r?\n/).length;
    }
    return { totalLines, needsToggle: totalLines > LOG_PREVIEW_LINE_LIMIT };
  }, [matchedEvidence]);

  const visibleHistory = useMemo(() => {
    if (!matchedEvidence) return [];
    return historyExpanded
      ? matchedEvidence.history
      : selectRecentHistoryEntries(
          matchedEvidence.history,
          matchedEvidence.launchId,
          DEFAULT_VISIBLE_HISTORY_RUNS,
        );
  }, [matchedEvidence, historyExpanded]);

  const hiddenHistoryCount = matchedEvidence
    ? matchedEvidence.history.length - visibleHistory.length
    : 0;

  const handleCopyId = async () => {
    if (!testCaseId) return;
    if (await copyTextSafely(testCaseId)) {
      setIdCopied(true);
      window.setTimeout(() => setIdCopied(false), 1800);
    }
  };

  const handleCopyLogs = async () => {
    if (!matchedEvidence || matchedEvidence.logs.length === 0) return;
    const text = formatEvidenceLogsText(
      matchedEvidence.logs,
      dateFmt,
      timeZone,
      matchedEvidence.item.startTime,
    );
    if (await copyTextSafely(text)) {
      setLogsCopied(true);
      window.setTimeout(() => setLogsCopied(false), 1800);
    }
  };

  const buildPinRef = (): CaseRef => ({
    launchId: target.launchId,
    itemId: target.itemId,
    baselineId: matchedEvidence?.baselineLaunchId ?? target.baselineId ?? null,
    rowDomId: target.rowDomId,
    label: displayName,
    testCaseId,
    itemSnapshot: itemSnapshot ?? target.itemSnapshot ?? null,
  });

  const isLoading = (pane.loading || (!matchedEvidence && !pane.error && !pane.canceled));

  return (
    <section
      className="pj-case-ws"
      data-testid="case-investigation-workspace"
      data-launch-id={String(target.launchId)}
      data-item-id={String(target.itemId)}
      data-test-case-id={testCaseId ?? ''}
      aria-busy={isLoading}
    >
      {/* 1. Top Investigation Bar */}
      <div className="pj-case-bar" data-testid="case-investigation-bar">
        <div className="pj-case-bar__left">
          <button
            type="button"
            className="btn btn--sm"
            data-testid="case-back-to-list"
            onClick={onBackToList}
          >
            ← {t('pj.case.returnToList')}
          </button>
          {hasNav && (
            <span className="pj-case-bar__context num">
              {t('pj.case.queueContext', {
                current: currentNavIndex + 1,
                total: navList.length,
                pool: totalPoolCount,
              })}
            </span>
          )}
        </div>

        <div className="pj-case-bar__right">
          {hasNav && (
            <div className="pj-case-nav-group" role="group" aria-label={t('pj.insp.navAria')}>
              <span className="pj-drawer-nav-pos num" data-testid="case-nav-pos">
                {t('pj.insp.navPosition', {
                  current: currentNavIndex + 1,
                  total: navList.length,
                })}
              </span>
              <button
                type="button"
                className="btn btn--sm pj-nav-step-btn"
                data-testid="case-prev-btn"
                disabled={!canPrev}
                title={t('pj.insp.prevTitle')}
                aria-label={t('pj.insp.prevAria')}
                onClick={() => stepCase(-1)}
              >
                ← {t('pj.insp.prev')} (K)
              </button>
              <button
                type="button"
                className="btn btn--sm pj-nav-step-btn"
                data-testid="case-next-btn"
                disabled={!canNext}
                title={t('pj.insp.nextTitle')}
                aria-label={t('pj.insp.nextAria')}
                onClick={() => stepCase(1)}
              >
                {t('pj.insp.next')} (J) →
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn btn--sm btn--primary"
            data-testid="enter-dual-compare-btn"
            onClick={() => onEnterDualCompare(buildPinRef())}
          >
            {t('pj.case.pinAndCompare')}
          </button>
        </div>
      </div>

      {hasNav && (boundaryNote || !canPrev || !canNext) && (
        <div className="pj-case-boundary" role="status" aria-live="polite" data-testid="case-nav-boundary">
          {boundaryNote === 'start' || (!canPrev && navList.length > 1)
            ? t('pj.insp.atStart')
            : boundaryNote === 'end' || (!canNext && navList.length > 1)
              ? t('pj.insp.atEnd')
              : navList.length === 1
                ? t('pj.insp.onlyItem')
                : null}
          {' · '}
          <span className="mono">J / K · Esc</span>
        </div>
      )}

      {sourceOutsideFilter && (
        <div className="pj-notice" role="status" data-testid="single-source-outside-filter">
          <span>{t('pj.case.sourceGone')}</span>
          {onClearAllFilters && (
            <button type="button" className="btn btn--sm" onClick={onClearAllFilters}>
              {t('pj.case.clearAllFilters')}
            </button>
          )}
        </div>
      )}

      {/* 2. Complete Case Identity Header */}
      <header className="pj-case-identity" data-testid="single-case-identity">
        <div className="pj-case-identity__top">
          <div className="pj-case-identity__badges">
            {status && (
              <span className={`pj-pill ${status.toLowerCase()}`}>
                {formatLeafStatus(status, t)}
              </span>
            )}
            {itemSnapshot?.lifecycle && (
              <span className={`pj-pill ${itemSnapshot.lifecycle}`}>
                {t(`pj.lc.${itemSnapshot.lifecycle}`)}
              </span>
            )}
            {defect && (
              <span className={`pj-def-tag ${defect.typeRef}`}>
                {defect.shortName} · {defect.longName}
              </span>
            )}
            {matchedEvidence?.item.retryRecovered && (
              <span className="pj-pill unknown_history">
                {t('pj.st.retryRecoveredBadge', { att: matchedEvidence.item.attemptCount })}
              </span>
            )}
            {matchedEvidence?.item.retryExhausted && (
              <span className="pj-pill failed">
                {t('pj.st.retryExhaustedBadge', { att: matchedEvidence.item.attemptCount })}
              </span>
            )}
          </div>
          {startTime && (
            <div className="pj-case-identity__time num" title={startTime} data-testid="single-case-timestamp">
              <span className="pj-muted">{t('pj.case.tzLabel', { tz: tzBadge })}:</span>{' '}
              <time className="mono" dateTime={startTime}>
                {fmtShortDateTime(startTime, dateFmt, timeZone)}
              </time>
            </div>
          )}
        </div>

        <h2 ref={titleRef} tabIndex={-1} className="pj-case-identity__title">
          {numericHint && (
            <span className="pj-case-num-hint mono" aria-hidden="true">
              #{numericHint}
            </span>
          )}
          <span>{displayName}</span>
          {(matchedEvidence?.item.paramsLabel ?? itemSnapshot?.paramsLabel) && (
            <span className="mono pj-muted">
              {' '}
              [{matchedEvidence?.item.paramsLabel ?? itemSnapshot?.paramsLabel}]
            </span>
          )}
        </h2>
        {rawName && hasDistinctRawName(displayName, rawName) && (
          <p className="pj-case-identity__raw mono">{rawName}</p>
        )}

        <div className="pj-case-id-strip">
          <span className="pj-case-id-item">
            <em>testCaseId</em>
            {testCaseId ? (
              <code className="mono" data-testid="single-testcase-id">
                {testCaseId}
              </code>
            ) : (
              <span className="pj-warn">{t('pj.id.missingFull')}</span>
            )}
            {testCaseId && (
              <button
                type="button"
                className="text-button pj-id-copy-btn"
                data-testid="case-copy-id"
                onClick={handleCopyId}
              >
                {idCopied ? t('pj.case.idCopied') : t('pj.case.copyId')}
              </button>
            )}
          </span>
          <span className="pj-case-id-item num">
            <em>{t('pj.case.itemIdLabel')}</em>
            <code className="mono">#{target.itemId}</code>
          </span>
          <span className="pj-case-id-item num">
            <em>{t('pj.insp.caseEyebrow', { id: target.launchId })}</em>
          </span>
          {matchedEvidence?.item.testCaseHash !== null && matchedEvidence?.item.testCaseHash !== undefined && (
            <span className="pj-case-id-item num">
              <em>hash</em>
              <code className="mono">{matchedEvidence.item.testCaseHash}</code>
            </span>
          )}
        </div>
      </header>

      {/* 3. Primary Two-Column Evidence Canvas */}
      {isLoading ? (
        <div className="pj-panel pj-case-loading" role="status" aria-busy="true" data-testid="single-case-loading">
          <div className="pj-case-loading__head">
            <span>{t('pj.case.loadingTarget', { label: displayName, itemId: target.itemId })}</span>
            <button
              type="button"
              className="btn btn--sm"
              data-testid="case-cancel-load"
              onClick={onCancelLoad}
            >
              {t('pj.case.cancelLoad')}
            </button>
          </div>
          <div className="pj-skel-rows">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="pj-skel pj-skel-row" />
            ))}
          </div>
        </div>
      ) : pane.error ? (
        <div className="pj-notice danger" role="alert" data-testid="single-case-error">
          <span>{pane.error}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn--sm btn--primary" data-testid="case-retry-btn" onClick={onRetry}>
              {t('error.retry')}
            </button>
            <button type="button" className="btn btn--sm" onClick={onBackToList}>
              {t('pj.case.returnToList')}
            </button>
          </div>
        </div>
      ) : matchedEvidence ? (
        <>
          <div className="pj-case-grid">
            {/* Main Column: Error Callout, CodeRef :line, Scrollable/Expandable Logs, Native RP Links */}
            <div className="pj-case-main" data-testid="single-primary-evidence">
              {/* Error Type & Core Assertion Summary */}
              <div
                className={`pj-case-card pj-case-error-box${primaryError ? ' has-error' : ''}`}
                data-testid="single-error-callout"
              >
                <div className="pj-case-card__head">
                  <span className="pj-eyebrow" style={{ color: primaryError ? 'var(--critical)' : 'var(--ink-2)' }}>
                    {t('pj.insp.errorSummary')}
                  </span>
                  {primaryError?.errorType && (
                    <span className="pj-error-type-badge mono" data-testid="single-error-type">
                      {primaryError.errorType}
                    </span>
                  )}
                </div>
                {primaryError ? (
                  <p className="pj-case-error-summary mono">{primaryError.headline}</p>
                ) : (
                  <p className="pj-case-no-log-note">{t('pj.case.noAssertionFallback')}</p>
                )}

                {codeRefParts && (
                  <div className="pj-coderef-row" data-testid="single-coderef">
                    <span className="pj-coderef-label">{t('pj.case.codeLocation')}</span>
                    <code className="pj-coderef-val mono">
                      <span className="pj-coderef-path">{codeRefParts.path}</span>
                      {codeRefParts.line !== null && (
                        <strong className="pj-coderef-line">:{codeRefParts.line}</strong>
                      )}
                    </code>
                  </div>
                )}
              </div>

              {/* Execution Log Excerpt & Full Stack Trace */}
              <div className="pj-case-card pj-case-logs-card">
                <div className="pj-case-card__head">
                  <div>
                    <span className="pj-eyebrow muted">{t('pj.insp.logTitle')}</span>
                    <p className="pj-grp-meta">{t('pj.insp.logRpNote')}</p>
                  </div>
                  <div className="pj-case-log-tools">
                    {logStats.needsToggle && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        data-testid="single-log-expand"
                        aria-expanded={logsExpanded}
                        onClick={() => setLogsExpanded((v) => !v)}
                      >
                        {logsExpanded
                          ? t('pj.case.collapseLog')
                          : t('pj.case.expandFullLog', { lines: logStats.totalLines })}
                      </button>
                    )}
                    {matchedEvidence.logs.length > 0 && (
                      <button
                        type="button"
                        className="btn btn--sm pj-copy-btn"
                        data-testid="single-copy-logs"
                        onClick={handleCopyLogs}
                      >
                        {logsCopied ? t('pj.insp.copied') : t('pj.insp.copySnippet')}
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className={`pj-log-box pj-log-box--workspace${logsExpanded ? ' is-expanded' : ''}`}
                  data-testid="single-log-box"
                >
                  {matchedEvidence.logs.length > 0 ? (
                    matchedEvidence.logs.map((l, idx) => {
                      const lvl = (l.level || 'INFO').toUpperCase();
                      const lvlCls =
                        lvl === 'ERROR' || lvl === 'FATAL'
                          ? 'err'
                          : lvl === 'WARN' || lvl === 'WARNING'
                            ? 'warn'
                            : 'info';
                      const ts = formatLogTimestamp(l.time, dateFmt, timeZone, {
                        referenceTime: matchedEvidence.item.startTime,
                      });
                      return (
                        <div key={idx} className="pj-log-line">
                          <span className={`pj-log-lvl ${lvlCls}`}>[{lvl}]</span>
                          {ts.display && (
                            <span className="pj-log-ts" title={ts.title}>
                              {' '}
                              {ts.display}
                            </span>
                          )}
                          <span className="pj-log-msg"> {l.message}</span>
                        </div>
                      );
                    })
                  ) : (
                    <span className="pj-muted">{t('pj.insp.noLogs')}</span>
                  )}
                </div>

                <div className="pj-drawer-actions" style={{ marginTop: 10 }} data-testid="single-rp-actions">
                  <ExternalLink
                    className="btn btn--primary btn--sm"
                    href={testItemUrl(
                      overview.rpBaseUrl,
                      overview.rpVersion,
                      overview.project,
                      matchedEvidence.launchId,
                      matchedEvidence.item.itemId,
                      matchedEvidence.item.pathItemIds,
                    )}
                  >
                    {t('pj.insp.openItemRp')}
                  </ExternalLink>
                  <ExternalLink
                    className="btn btn--sm"
                    href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, matchedEvidence.launchId)}
                  >
                    {t('pj.insp.openLaunchRp', { id: matchedEvidence.launchId })}
                  </ExternalLink>
                </div>
              </div>
            </div>

            {/* Side Column: Baseline vs Current, Retries, Ambiguous Siblings, Attributes */}
            <aside className="pj-case-side" data-testid="single-baseline-card">
              {/* Baseline vs Candidate */}
              {matchedEvidence.baselineLaunchId && matchedEvidence.baselineLaunchId !== matchedEvidence.launchId && (
                <div className="pj-case-card">
                  <div className="pj-case-card__head">
                    <span className="pj-eyebrow muted">{t('pj.insp.baseVsCand')}</span>
                    <button
                      type="button"
                      className="btn btn--sm"
                      data-testid="single-full-compare-btn"
                      onClick={() =>
                        onFullComparePair(
                          matchedEvidence.baselineLaunchId!,
                          matchedEvidence.launchId,
                          buildPinRef(),
                        )
                      }
                    >
                      {t('pj.feed.fullDiff')}
                    </button>
                  </div>
                  <div className="pj-kv-grid">
                    <div className="pj-kv">
                      <span>
                        {t('pj.tl.baseline')} #{matchedEvidence.baselineLaunchId}
                      </span>
                      {matchedEvidence.baselineRecords.length > 1 ? (
                        <strong className="pj-warn">
                          {t('pj.cp.badgeAmbig', { n: matchedEvidence.baselineRecords.length })}
                        </strong>
                      ) : matchedEvidence.baselineRecords[0] ? (
                        <>
                          <strong>
                            {formatLeafStatus(matchedEvidence.baselineRecords[0].status, t)} ·{' '}
                            {fmtDurationMs(matchedEvidence.baselineRecords[0].finalDurationMs)}
                          </strong>
                          <ExternalLink
                            className="pj-rp-mini"
                            href={testItemUrl(
                              overview.rpBaseUrl,
                              overview.rpVersion,
                              overview.project,
                              matchedEvidence.baselineLaunchId,
                              matchedEvidence.baselineRecords[0].itemId,
                              matchedEvidence.baselineRecords[0].pathItemIds,
                            )}
                          >
                            {t('pj.insp.openBaseItem')}
                          </ExternalLink>
                        </>
                      ) : (
                        <strong className="pj-muted">
                          {matchedEvidence.item.testCaseId ? t('pj.cp.absent') : t('pj.cp.badgeMissingId')}
                        </strong>
                      )}
                    </div>

                    <div className="pj-kv">
                      <span>
                        {t('pj.cp.candidate')} #{matchedEvidence.launchId}
                      </span>
                      <strong>
                        {formatLeafStatus(matchedEvidence.item.status, t)} ·{' '}
                        {fmtDurationMs(matchedEvidence.item.finalDurationMs)}
                      </strong>
                      <ExternalLink
                        className="pj-rp-mini"
                        href={testItemUrl(
                          overview.rpBaseUrl,
                          overview.rpVersion,
                          overview.project,
                          matchedEvidence.launchId,
                          matchedEvidence.item.itemId,
                          matchedEvidence.item.pathItemIds,
                        )}
                      >
                        {t('pj.insp.openCandItem')}
                      </ExternalLink>
                    </div>
                  </div>
                </div>
              )}

              {/* Timing & Retries */}
              <div className="pj-case-card">
                <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 6 }}>
                  {matchedEvidence.item.retries.length > 0
                    ? t('pj.insp.retriesTitle', { n: matchedEvidence.item.attemptCount })
                    : t('pj.fl.colDuration')}
                </span>
                <div className="pj-kv-grid three num">
                  <div className="pj-kv">
                    <span>{t('pj.st.colFinal')}</span>
                    <strong className="mono">{fmtDurationMs(matchedEvidence.item.finalDurationMs)}</strong>
                  </div>
                  <div className="pj-kv">
                    <span>{t('pj.st.colCumulative')}</span>
                    <strong className="mono">{fmtDurationMs(matchedEvidence.item.cumulativeDurationMs)}</strong>
                  </div>
                  <div className="pj-kv">
                    <span>{t('pj.insp.retryOverhead')}</span>
                    <strong className="mono">{fmtDurationMs(matchedEvidence.item.retryOverheadMs)}</strong>
                  </div>
                </div>
                {matchedEvidence.item.retries.length > 0 && (
                  <div className="pj-retry-list">
                    {matchedEvidence.item.retries.map((r, idx) => (
                      <div key={r.id || idx} className="pj-retry-row">
                        <span className="mono">
                          {t('pj.insp.attemptNum', { n: idx + 1 })} · <b>{formatLeafStatus(r.status, t)}</b>
                        </span>
                        <span className="mono pj-muted">{fmtDurationMs(r.durationMs)}</span>
                      </div>
                    ))}
                    <div className="pj-retry-row is-final">
                      <span className="mono">
                        {t('pj.insp.attemptFinal', { n: matchedEvidence.item.attemptCount })} ·{' '}
                        {formatLeafStatus(matchedEvidence.item.status, t)}
                      </span>
                      <span className="mono">{fmtDurationMs(matchedEvidence.item.finalDurationMs)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Ambiguous Launch Siblings (DI-04 / FR-03) */}
              {matchedEvidence.ambiguousLaunchRecords.length > 1 && (
                <div className="pj-case-card pj-case-card--warn">
                  <span className="pj-eyebrow" style={{ color: 'var(--attention)', display: 'block', marginBottom: 6 }}>
                    {t('pj.insp.ambigLaunchTitle', { n: matchedEvidence.ambiguousLaunchRecords.length })}
                  </span>
                  {matchedEvidence.ambiguousLaunchRecords.map((rec) => (
                    <div key={rec.itemId} className="pj-retry-row">
                      <span className="mono" style={{ fontSize: 11.5 }}>
                        {rec.paramsLabel ? `[${rec.paramsLabel}]` : `#${rec.itemId}`} ·{' '}
                        <b>{formatLeafStatus(rec.status, t)}</b> · {fmtDurationMs(rec.finalDurationMs)}
                      </span>
                      <ExternalLink
                        className="pj-rp-mini"
                        href={testItemUrl(
                          overview.rpBaseUrl,
                          overview.rpVersion,
                          overview.project,
                          matchedEvidence.launchId,
                          rec.itemId,
                          rec.pathItemIds,
                        )}
                      >
                        RP #{rec.itemId}
                      </ExternalLink>
                    </div>
                  ))}
                  <p className="pj-sig-detail" style={{ marginTop: 6 }}>
                    {t('pj.insp.ambigLaunchNote')}
                  </p>
                </div>
              )}

              {/* Native Item Attributes & Tags */}
              <div className="pj-case-card">
                <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 6 }}>
                  {t('pj.insp.attrsAria')}
                </span>
                <div className="pj-attr-list" aria-label={t('pj.insp.attrsAria')}>
                  {Object.entries(matchedEvidence.item.attributes).length > 0 ||
                  (matchedEvidence.item.tags && matchedEvidence.item.tags.length > 0) ? (
                    <>
                      {Object.entries(matchedEvidence.item.attributes).flatMap(([k, vals]) =>
                        vals.map((v) => (
                          <span key={`${k}:${v}`} className="pj-attr-chip">
                            <em>{k}:</em>
                            {v}
                          </span>
                        )),
                      )}
                      {(matchedEvidence.item.tags ?? []).map((tag) => (
                        <span key={`tag:${tag}`} className="pj-attr-chip">
                          {tag}
                        </span>
                      ))}
                    </>
                  ) : (
                    <span className="pj-attr-chip missing">{t('pj.meta.noItemAttrs')}</span>
                  )}
                  {matchedEvidence.item.suitePath && (
                    <span className="pj-attr-chip">
                      <em>{t('pj.dim.suite')}:</em>
                      {matchedEvidence.item.suitePath}
                    </span>
                  )}
                </div>
              </div>
            </aside>
          </div>

          {/* 4. Interactive Recent Runs History Strip + Full History Disclosure */}
          {matchedEvidence.history.length > 0 && (
            <section className="pj-case-card pj-case-history" data-testid="single-history-section">
              <div className="pj-case-card__head">
                <div>
                  <span className="pj-eyebrow muted">{t('pj.insp.historyTitle')}</span>
                  <p className="pj-insp-cue" style={{ marginTop: 2 }}>
                    {t('pj.insp.cohortCompareCue', { id: matchedEvidence.launchId })}
                  </p>
                </div>
                <span className="pj-grp-meta num">
                  {matchedEvidence.history.length > DEFAULT_VISIBLE_HISTORY_RUNS && !historyExpanded
                    ? t('pj.insp.historyShowingRecent', {
                        shown: visibleHistory.length,
                        total: matchedEvidence.history.length,
                      })
                    : t('pj.insp.historyChecked', { n: matchedEvidence.historyMeta.cohortRunsChecked })}
                  {matchedEvidence.historyMeta.hashCollisionFilteredCount > 0 &&
                    ` · ${t('pj.insp.hashCollFiltered', { n: matchedEvidence.historyMeta.hashCollisionFilteredCount })}`}
                </span>
              </div>

              <div className="pj-drawer-hist-grid pj-case-hist-grid">
                {visibleHistory.map((h) => {
                  const cls =
                    h.status === 'AMBIGUOUS'
                      ? 'AMB'
                      : h.status === 'FAILED'
                        ? 'F'
                        : h.status === 'SKIPPED'
                          ? 'S'
                          : h.status === 'PASSED'
                            ? h.retryCount > 0
                              ? 'PR'
                              : 'P'
                            : '';
                  const isCur = h.launchId === matchedEvidence.launchId;
                  const statusDisp = formatLeafStatus(h.status, t);
                  const tileAria = isCur
                    ? t('pj.insp.currentTileAria', { runId: h.launchId, status: statusDisp })
                    : t('pj.insp.compareTileAria', {
                        runId: h.launchId,
                        status: statusDisp,
                        curId: matchedEvidence.launchId,
                      });
                  const tileTitle = h.ambiguousInRun
                    ? `#${h.launchId}: ${t('pj.fl.ambigCellTip', { count: h.records.length })}${!isCur ? ` — ${tileAria}` : ''}`
                    : `#${h.launchId} (${fmtShortDate(h.date, dateFmt)}): ${statusDisp}${!isCur ? ` — ${tileAria}` : ''}`;
                  return (
                    <button
                      key={h.launchId}
                      type="button"
                      className={`pj-dh-cell ${cls}${isCur ? ' cur' : ' interactive'}`}
                      disabled={isCur}
                      aria-current={isCur ? 'true' : undefined}
                      aria-label={tileAria}
                      title={tileTitle}
                      onClick={() => {
                        if (!isCur) {
                          onFullComparePair(
                            Math.min(h.launchId, matchedEvidence.launchId),
                            Math.max(h.launchId, matchedEvidence.launchId),
                            buildPinRef(),
                          );
                        }
                      }}
                    >
                      <b>#{h.launchId}</b>
                      <span>{formatCohortTileShort(h.status, h.retryCount, h.records.length, t)}</span>
                    </button>
                  );
                })}
              </div>

              {matchedEvidence.history.length > DEFAULT_VISIBLE_HISTORY_RUNS && (
                <div className="pj-drawer-hist-toggle-row">
                  <button
                    type="button"
                    className="text-button pj-drawer-hist-toggle"
                    data-testid="single-history-toggle"
                    aria-expanded={historyExpanded}
                    onClick={() => setHistoryExpanded((v) => !v)}
                  >
                    {historyExpanded
                      ? t('pj.insp.historyCollapse', { n: DEFAULT_VISIBLE_HISTORY_RUNS })
                      : t('pj.insp.historyExpandAll', {
                          total: matchedEvidence.history.length,
                          more: hiddenHistoryCount,
                        })}
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      ) : null}
    </section>
  );
}
