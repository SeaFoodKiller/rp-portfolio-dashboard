/**
 * Project B — On-Demand Dual-Case Side-by-Side Verification Workspace
 *
 * Explicitly opt-in from Single-Case (`Pin & compare side-by-side`) or a failure row.
 * Guarantees:
 * - Strict per-pane physical identity (`launchId:itemId`), independent loading/error/retry/cancel
 * - Left (`pinned`) survives *local* filter changes with explicit R15 out-of-filter warning & recovery;
 *   Right (`compare`) strictly obeys active filtered list
 * - Neutral factual lexical comparison banner (NEVER claims same/different root cause)
 * - Zero-duplicate-fetch Swap, Read-alone exits on both sides, J/K right-side stepping, Esc exit
 * - Readable long traces & responsive vertical stacking below 1060px with zero horizontal overflow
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
} from './EvidenceInspector';
import {
  compareDualCaseLexicalSummary,
  isMatchingPaneEvidence,
  leafItemToCaseRef,
  type CaseRef,
  type PaneLoadState,
} from '../caseWorkspaceState';

export interface DualCaseCompareViewProps {
  overview: ProjectOverviewDto;
  anchorLaunchId: number;
  baselineLaunchId: number | null;
  visibleItems: readonly EnrichedLeafItem[];
  allItems: readonly EnrichedLeafItem[];
  pinned: CaseRef;
  compare: CaseRef | null;
  pinnedPane: PaneLoadState;
  comparePane: PaneLoadState;
  onSelectPinned: (next: CaseRef) => void;
  onSelectCompare: (next: CaseRef | null) => void;
  onSwapSides: () => void;
  onReadAlone: (target: CaseRef) => void;
  onExitToSingle: () => void;
  onBackToList: () => void;
  onRetryPinned: () => void;
  onRetryCompare: () => void;
  onCancelPinned: () => void;
  onCancelCompare: () => void;
  onClearFiltersAndReadAlone: (target: CaseRef) => void;
  onClearAllFilters: () => void;
  onFullComparePair: (baseId: number, candId: number, originCase: CaseRef) => void;
  timeZone?: string;
}

const DUAL_LOG_PREVIEW_LINE_LIMIT = 14;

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

interface DualEvidencePaneProps {
  side: 'pinned' | 'compare';
  overview: ProjectOverviewDto;
  target: CaseRef | null;
  pane: PaneLoadState;
  itemSnapshot: EnrichedLeafItem | null;
  outOfFilter: boolean;
  dateFmt: string;
  timeZone?: string;
  headerControls: React.ReactNode;
  outOfFilterBanner?: React.ReactNode;
  emptyState?: React.ReactNode;
  onReadAlone: (target: CaseRef) => void;
  onRetry: () => void;
  onCancel: () => void;
  onFullComparePair: (baseId: number, candId: number, originCase: CaseRef) => void;
}

function DualEvidencePane({
  side,
  overview,
  target,
  pane,
  itemSnapshot,
  outOfFilter,
  dateFmt,
  timeZone,
  headerControls,
  outOfFilterBanner,
  emptyState,
  onReadAlone,
  onRetry,
  onCancel,
  onFullComparePair,
}: DualEvidencePaneProps) {
  const [idCopied, setIdCopied] = useState(false);
  const [logsCopied, setLogsCopied] = useState(false);
  const [logsExpanded, setLogsExpanded] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);

  useEffect(() => {
    setIdCopied(false);
    setLogsCopied(false);
    setLogsExpanded(false);
    setHistoryExpanded(false);
  }, [target?.launchId, target?.itemId]);

  const matchedEvidence: ItemEvidenceDto | null = isMatchingPaneEvidence(target, pane.evidence)
    ? pane.evidence
    : null;

  const displayName =
    matchedEvidence?.item.displayName ??
    itemSnapshot?.displayName ??
    target?.label ??
    (target ? `#${target.itemId}` : '');
  const rawName = matchedEvidence?.item.name ?? itemSnapshot?.name ?? null;
  const testCaseId =
    matchedEvidence?.item.testCaseId ??
    itemSnapshot?.testCaseId ??
    target?.testCaseId ??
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

  const logStats = useMemo(() => {
    if (!matchedEvidence || matchedEvidence.logs.length === 0) {
      return { totalLines: 0, needsToggle: false };
    }
    let totalLines = 0;
    for (const l of matchedEvidence.logs) {
      totalLines += (l.message ?? '').split(/\r?\n/).length;
    }
    return { totalLines, needsToggle: totalLines > DUAL_LOG_PREVIEW_LINE_LIMIT };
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

  const isLoading = Boolean(target) && (pane.loading || (!matchedEvidence && !pane.error && !pane.canceled));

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

  const resolvedRef: CaseRef | null = target
    ? {
        launchId: target.launchId,
        itemId: target.itemId,
        baselineId: matchedEvidence?.baselineLaunchId ?? target.baselineId ?? null,
        rowDomId: target.rowDomId,
        label: displayName,
        testCaseId,
        itemSnapshot: itemSnapshot ?? target.itemSnapshot ?? null,
      }
    : null;

  return (
    <article
      className={`pj-dual-pane pj-dual-pane--${side}${outOfFilter ? ' is-out-of-filter' : ''}`}
      data-pane={side}
      data-launch-id={target ? String(target.launchId) : ''}
      data-item-id={target ? String(target.itemId) : ''}
      data-test-case-id={testCaseId ?? ''}
      data-out-of-filter={outOfFilter ? 'true' : 'false'}
      aria-busy={isLoading}
    >
      <header className="pj-dual-pane__controls">
        {headerControls}
        {resolvedRef && (
          <button
            type="button"
            className="text-button pj-dual-alone-btn"
            data-testid={`dual-read-alone-${side}`}
            onClick={() => onReadAlone(resolvedRef)}
          >
            {t('pj.dual.readAlone')} →
          </button>
        )}
      </header>

      {outOfFilterBanner}

      {!target ? (
        <div className="pj-dual-empty" data-testid={`dual-${side}-empty`}>
          {emptyState}
        </div>
      ) : (
        <div className="pj-dual-pane__body">
          {/* Identity Block */}
          <div className="pj-dual-identity">
            <div className="pj-dual-identity__badges">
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
                  {defect.shortName}
                </span>
              )}
              {startTime && (
                <time className="pj-dual-time mono num" dateTime={startTime} title={`${startTime} (${tzBadge})`}>
                  {fmtShortDateTime(startTime, dateFmt, timeZone)} · {tzBadge}
                </time>
              )}
            </div>

            <h3 className="pj-dual-title">
              {numericHint && (
                <span className="pj-case-num-hint mono" aria-hidden="true">
                  #{numericHint}
                </span>
              )}
              <span>{displayName}</span>
            </h3>
            {rawName && hasDistinctRawName(displayName, rawName) && (
              <p className="pj-case-identity__raw mono">{rawName}</p>
            )}

            <div className="pj-dual-id-row">
              <span className="pj-case-id-item">
                <em>testCaseId</em>
                {testCaseId ? (
                  <code className="mono" data-testid={`dual-testcase-id-${side}`}>
                    {testCaseId}
                  </code>
                ) : (
                  <span className="pj-warn">{t('pj.id.missingShort')}</span>
                )}
                {testCaseId && (
                  <button
                    type="button"
                    className="text-button pj-id-copy-btn"
                    data-testid={`dual-copy-id-${side}`}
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
                <em>#{target.launchId}</em>
              </span>
            </div>

            {codeRefParts && (
              <div className="pj-coderef-row pj-coderef-row--compact" data-testid={`dual-coderef-${side}`}>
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

          {/* Per-pane Loading / Error / Canceled / Evidence */}
          {isLoading ? (
            <div className="pj-dual-loading" role="status" aria-busy="true" data-testid={`dual-loading-${side}`}>
              <div className="pj-case-loading__head">
                <span>{t('pj.case.loadingTarget', { label: displayName, itemId: target.itemId })}</span>
                <button
                  type="button"
                  className="btn btn--sm"
                  data-testid={`dual-cancel-${side}`}
                  onClick={onCancel}
                >
                  {t('pj.common.cancel')}
                </button>
              </div>
              <div className="pj-skel-rows">
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="pj-skel pj-skel-row" />
                ))}
              </div>
            </div>
          ) : pane.error ? (
            <div className="pj-notice danger pj-dual-error" role="alert" data-testid={`dual-error-${side}`}>
              <span>{t('pj.dual.paneError', { message: pane.error })}</span>
              <button
                type="button"
                className="btn btn--sm btn--primary"
                data-testid={`dual-retry-${side}`}
                onClick={onRetry}
              >
                {t('error.retry')}
              </button>
            </div>
          ) : pane.canceled ? (
            <div className="pj-notice" role="status" data-testid={`dual-canceled-${side}`}>
              <span>{t('pj.dual.paneCanceled')}</span>
              <button
                type="button"
                className="btn btn--sm"
                data-testid={`dual-retry-${side}`}
                onClick={onRetry}
              >
                {t('error.retry')}
              </button>
            </div>
          ) : matchedEvidence ? (
            <>
              {/* Aligned Error Summary */}
              <div
                className={`pj-dual-error-callout${primaryError ? ' has-error' : ''}`}
                data-testid={`dual-error-callout-${side}`}
              >
                <div className="pj-case-card__head">
                  <span className="pj-eyebrow" style={{ color: primaryError ? 'var(--critical)' : 'var(--ink-2)' }}>
                    {t('pj.insp.errorSummary')}
                  </span>
                  {primaryError?.errorType && (
                    <span className="pj-error-type-badge mono">{primaryError.errorType}</span>
                  )}
                </div>
                {primaryError ? (
                  <p className="pj-case-error-summary mono">{primaryError.headline}</p>
                ) : (
                  <p className="pj-case-no-log-note">{t('pj.case.noAssertionFallback')}</p>
                )}
              </div>

              {/* Execution Log Excerpt & Expandable Full Trace */}
              <div className="pj-dual-logs">
                <div className="pj-case-card__head">
                  <span className="pj-eyebrow muted">{t('pj.insp.logTitle')}</span>
                  <div className="pj-case-log-tools">
                    {logStats.needsToggle && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        data-testid={`dual-log-expand-${side}`}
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
                        data-testid={`dual-copy-logs-${side}`}
                        onClick={handleCopyLogs}
                      >
                        {logsCopied ? t('pj.insp.copied') : t('pj.insp.copySnippet')}
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className={`pj-log-box pj-log-box--dual${logsExpanded ? ' is-expanded' : ''}`}
                  data-testid={`dual-log-box-${side}`}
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
              </div>

              {/* Compact Metrics + Native RP Links */}
              <div className="pj-dual-meta-foot">
                <div className="pj-dual-durations num">
                  <span>
                    {t('pj.st.colFinal')}: <strong className="mono">{fmtDurationMs(matchedEvidence.item.finalDurationMs)}</strong>
                  </span>
                  {matchedEvidence.item.retries.length > 0 && (
                    <span>
                      · {t('pj.common.attemptsShort', { n: matchedEvidence.item.attemptCount })} (
                      {fmtDurationMs(matchedEvidence.item.cumulativeDurationMs)})
                    </span>
                  )}
                </div>
                <div className="pj-dual-rp-links">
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
                    {t('pj.insp.openItemRp')}
                  </ExternalLink>
                  <ExternalLink
                    className="pj-rp-mini"
                    href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, matchedEvidence.launchId)}
                  >
                    #{matchedEvidence.launchId}
                  </ExternalLink>
                  {matchedEvidence.baselineLaunchId &&
                    matchedEvidence.baselineLaunchId !== matchedEvidence.launchId &&
                    resolvedRef && (
                      <button
                        type="button"
                        className="text-button"
                        style={{ fontSize: 11.5 }}
                        onClick={() =>
                          onFullComparePair(
                            matchedEvidence.baselineLaunchId!,
                            matchedEvidence.launchId,
                            resolvedRef,
                          )
                        }
                      >
                        {t('pj.feed.fullDiff')}
                      </button>
                    )}
                </div>
              </div>

              {/* Compact Recent History + Full Disclosure */}
              {matchedEvidence.history.length > 0 && (
                <div className="pj-dual-history" data-testid={`dual-history-${side}`}>
                  <div className="pj-case-card__head">
                    <span className="pj-eyebrow muted">{t('pj.insp.historyTitle')}</span>
                    {matchedEvidence.history.length > DEFAULT_VISIBLE_HISTORY_RUNS && (
                      <button
                        type="button"
                        className="text-button"
                        style={{ fontSize: 11 }}
                        data-testid={`dual-history-toggle-${side}`}
                        aria-expanded={historyExpanded}
                        onClick={() => setHistoryExpanded((v) => !v)}
                      >
                        {historyExpanded
                          ? t('pj.dual.collapseHistory', { n: DEFAULT_VISIBLE_HISTORY_RUNS })
                          : t('pj.dual.viewFullHistory', { n: matchedEvidence.history.length })}
                      </button>
                    )}
                  </div>
                  <div className="pj-drawer-hist-grid pj-dual-hist-grid">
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
                      return (
                        <button
                          key={h.launchId}
                          type="button"
                          className={`pj-dh-cell ${cls}${isCur ? ' cur' : ' interactive'}`}
                          disabled={isCur}
                          title={`#${h.launchId} (${fmtShortDate(h.date, dateFmt)}): ${formatLeafStatus(h.status, t)}`}
                          onClick={() => {
                            if (!isCur && resolvedRef) {
                              onFullComparePair(
                                Math.min(h.launchId, matchedEvidence.launchId),
                                Math.max(h.launchId, matchedEvidence.launchId),
                                resolvedRef,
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
                </div>
              )}
            </>
          ) : null}
        </div>
      )}
    </article>
  );
}

export function DualCaseCompareView(props: DualCaseCompareViewProps) {
  const {
    overview,
    anchorLaunchId,
    baselineLaunchId,
    visibleItems,
    allItems,
    pinned,
    compare,
    pinnedPane,
    comparePane,
    onSelectPinned,
    onSelectCompare,
    onSwapSides,
    onReadAlone,
    onExitToSingle,
    onBackToList,
    onRetryPinned,
    onRetryCompare,
    onCancelPinned,
    onCancelCompare,
    onClearFiltersAndReadAlone,
    onClearAllFilters,
    onFullComparePair,
    timeZone,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const isPinnedInFilter = useMemo(
    () =>
      pinned.launchId === anchorLaunchId &&
      visibleItems.some((it) => it.itemId === pinned.itemId),
    [anchorLaunchId, pinned.itemId, pinned.launchId, visibleItems],
  );
  const isPinnedOutOfFilter = !isPinnedInFilter;

  const pinnedSnapshot = useMemo(
    () =>
      pinned.launchId === anchorLaunchId
        ? allItems.find((it) => it.itemId === pinned.itemId) ?? pinned.itemSnapshot ?? null
        : pinned.itemSnapshot ?? null,
    [allItems, anchorLaunchId, pinned],
  );

  const compareSnapshot = useMemo(
    () =>
      compare && compare.launchId === anchorLaunchId
        ? visibleItems.find((it) => it.itemId === compare.itemId) ?? compare.itemSnapshot ?? null
        : compare?.itemSnapshot ?? null,
    [anchorLaunchId, compare, visibleItems],
  );

  const compareIndex = useMemo(() => {
    if (!compare || compare.launchId !== anchorLaunchId) return -1;
    return visibleItems.findIndex((it) => it.itemId === compare.itemId);
  }, [anchorLaunchId, compare, visibleItems]);

  const canComparePrev = compareIndex > 0;
  const canCompareNext = compareIndex >= 0 && compareIndex < visibleItems.length - 1;

  const stepCompare = (delta: -1 | 1) => {
    if (visibleItems.length === 0) return;
    if (compareIndex < 0) {
      onSelectCompare(leafItemToCaseRef(visibleItems[0], anchorLaunchId, baselineLaunchId));
      return;
    }
    const nextIdx = compareIndex + delta;
    if (nextIdx < 0 || nextIdx >= visibleItems.length) return;
    onSelectCompare(leafItemToCaseRef(visibleItems[nextIdx], anchorLaunchId, baselineLaunchId));
  };

  // J / K steps Right (`compare`) pane; Esc exits Dual -> Single (never clearing search!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        if (isEditableKeyTarget(e.target)) return;
        e.preventDefault();
        onExitToSingle();
        return;
      }
      if (isEditableKeyTarget(e.target)) return;
      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        stepCompare(1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        stepCompare(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const matchedPinned = isMatchingPaneEvidence(pinned, pinnedPane.evidence) ? pinnedPane.evidence : null;
  const matchedCompare = isMatchingPaneEvidence(compare, comparePane.evidence) ? comparePane.evidence : null;
  const lexicalResult = useMemo(
    () => compareDualCaseLexicalSummary(matchedPinned, matchedCompare),
    [matchedPinned, matchedCompare],
  );

  return (
    <section className="pj-dual-ws" data-testid="dual-case-workspace">
      {/* 1. Top Dual-Case Header */}
      <header className="pj-dual-header" data-testid="dual-case-header">
        <div className="pj-dual-header__left">
          <button
            type="button"
            className="btn btn--sm"
            data-testid="dual-back-to-list"
            onClick={onBackToList}
          >
            ← {t('pj.case.returnToList')}
          </button>
          <div>
            <h2 ref={headingRef} tabIndex={-1} className="pj-dual-header__title">
              {t('pj.dual.title')}
            </h2>
            <p className="pj-dual-header__sub">{t('pj.dual.pinnedHint')}</p>
          </div>
        </div>
        <div className="pj-dual-header__actions">
          <button
            type="button"
            className="btn btn--sm"
            data-testid="dual-swap-btn"
            disabled={!compare}
            onClick={onSwapSides}
          >
            ⇄ {t('pj.dual.swap')}
          </button>
          <button
            type="button"
            className="btn btn--sm"
            data-testid="dual-exit-btn"
            onClick={onExitToSingle}
          >
            {t('pj.dual.exit')} (Esc)
          </button>
        </div>
      </header>

      {/* 2. Neutral Factual Lexical Comparison Banner (NEVER claims same/different root cause!) */}
      {lexicalResult !== 'none' && (
        <div
          className={`pj-dual-lexical pj-dual-lexical--${lexicalResult}`}
          role="status"
          data-testid="dual-lexical-banner"
          data-lexical-result={lexicalResult}
        >
          <span>
            {lexicalResult === 'same_execution'
              ? t('pj.dual.sameCaseNote', { itemId: pinned.itemId })
              : lexicalResult === 'same_assertion_text'
                ? t('pj.dual.sameAssertionNote')
                : t('pj.dual.diffAssertionNote')}
          </span>
        </div>
      )}

      {/* 3. Narrow Viewport Stacking Hint (< 1060px) */}
      <div className="pj-dual-narrow-hint" data-testid="dual-narrow-hint">
        <span>{t('pj.dual.narrowHint')}</span>
        <button type="button" className="btn btn--sm" onClick={() => onReadAlone(pinned)}>
          {t('pj.dual.readAlone')}
        </button>
      </div>

      {/* 4. Two Strictly Isolated Panes */}
      <div className="pj-dual-grid">
        {/* Left Pane: Pinned */}
        <DualEvidencePane
          side="pinned"
          overview={overview}
          target={pinned}
          pane={pinnedPane}
          itemSnapshot={pinnedSnapshot}
          outOfFilter={isPinnedOutOfFilter}
          dateFmt={dateFmt}
          timeZone={timeZone}
          onReadAlone={onReadAlone}
          onRetry={onRetryPinned}
          onCancel={onCancelPinned}
          onFullComparePair={onFullComparePair}
          headerControls={
            <div className="pj-dual-pane__ctrl-left">
              <span className="pj-dual-role-badge pj-dual-role-badge--pinned">
                {t('pj.dual.pinnedLabel')}
              </span>
              <select
                className="pj-dual-select"
                aria-label={t('pj.dual.selectPinnedAria')}
                data-testid="dual-pinned-select"
                value={`${pinned.launchId}:${pinned.itemId}`}
                onChange={(e) => {
                  const [lStr, iStr] = e.target.value.split(':');
                  const itemId = Number(iStr);
                  const hit = visibleItems.find((it) => it.itemId === itemId) ?? allItems.find((it) => it.itemId === itemId);
                  if (hit) onSelectPinned(leafItemToCaseRef(hit, Number(lStr), baselineLaunchId));
                }}
              >
                {isPinnedOutOfFilter && (
                  <option value={`${pinned.launchId}:${pinned.itemId}`}>
                    [{t('pj.dual.outOfFilterBadge')}] {pinnedSnapshot?.displayName ?? pinned.label ?? `#${pinned.itemId}`} (#{pinned.itemId})
                  </option>
                )}
                {visibleItems.map((it) => (
                  <option key={it.itemId} value={`${anchorLaunchId}:${it.itemId}`}>
                    {it.displayName} (#{it.itemId})
                  </option>
                ))}
              </select>
            </div>
          }
          outOfFilterBanner={
            isPinnedOutOfFilter ? (
              <div className="pj-dual-out-banner" role="status" data-testid="dual-pinned-out-of-filter">
                <span>{t('pj.dual.outOfFilterBadge')}</span>
                <div className="pj-dual-out-banner__actions">
                  {visibleItems.length > 0 && (
                    <button
                      type="button"
                      className="btn btn--sm"
                      data-testid="dual-use-filtered-btn"
                      onClick={() =>
                        onSelectPinned(leafItemToCaseRef(visibleItems[0], anchorLaunchId, baselineLaunchId))
                      }
                    >
                      {t('pj.dual.outOfFilterSwitch')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--sm"
                    data-testid="dual-clear-and-read-alone-btn"
                    onClick={() => onClearFiltersAndReadAlone(pinned)}
                  >
                    {t('pj.dual.outOfFilterClear')}
                  </button>
                </div>
              </div>
            ) : undefined
          }
        />

        {/* Right Pane: Compare (strictly bound to active filtered list) */}
        <DualEvidencePane
          side="compare"
          overview={overview}
          target={compare}
          pane={comparePane}
          itemSnapshot={compareSnapshot}
          outOfFilter={false}
          dateFmt={dateFmt}
          timeZone={timeZone}
          onReadAlone={onReadAlone}
          onRetry={onRetryCompare}
          onCancel={onCancelCompare}
          onFullComparePair={onFullComparePair}
          headerControls={
            <div className="pj-dual-pane__ctrl-left">
              <span className="pj-dual-role-badge pj-dual-role-badge--compare">
                {t('pj.dual.compareLabel')}
              </span>
              <select
                className="pj-dual-select"
                aria-label={t('pj.dual.selectCompareAria')}
                data-testid="dual-compare-select"
                disabled={visibleItems.length === 0}
                value={compare ? `${compare.launchId}:${compare.itemId}` : ''}
                onChange={(e) => {
                  const [lStr, iStr] = e.target.value.split(':');
                  const itemId = Number(iStr);
                  const hit = visibleItems.find((it) => it.itemId === itemId);
                  if (hit) onSelectCompare(leafItemToCaseRef(hit, Number(lStr), baselineLaunchId));
                }}
              >
                {visibleItems.length === 0 ? (
                  <option value="">{t('pj.dual.noCompareCandidate')}</option>
                ) : (
                  visibleItems.map((it) => (
                    <option key={it.itemId} value={`${anchorLaunchId}:${it.itemId}`}>
                      {it.displayName} (#{it.itemId})
                    </option>
                  ))
                )}
              </select>
              {visibleItems.length > 0 && (
                <div className="pj-dual-step-btns">
                  <button
                    type="button"
                    className="btn btn--sm"
                    data-testid="dual-compare-prev"
                    disabled={!canComparePrev}
                    title={t('pj.insp.prevTitle')}
                    aria-label={t('pj.insp.prevAria')}
                    onClick={() => stepCompare(-1)}
                  >
                    ← K
                  </button>
                  <span className="pj-dual-step-pos num" data-testid="dual-compare-pos">
                    {compareIndex >= 0 ? `${compareIndex + 1}/${visibleItems.length}` : `0/${visibleItems.length}`}
                  </span>
                  <button
                    type="button"
                    className="btn btn--sm"
                    data-testid="dual-compare-next"
                    disabled={!canCompareNext}
                    title={t('pj.insp.nextTitle')}
                    aria-label={t('pj.insp.nextAria')}
                    onClick={() => stepCompare(1)}
                  >
                    J →
                  </button>
                </div>
              )}
            </div>
          }
          emptyState={
            visibleItems.length === 0 ? (
              <div className="pj-dual-empty-box">
                <p>{t('pj.dual.noCompareCandidate')}</p>
                <button
                  type="button"
                  className="btn btn--sm"
                  data-testid="dual-compare-clear-filters"
                  onClick={onClearAllFilters}
                >
                  {t('pj.case.clearAllFilters')}
                </button>
              </div>
            ) : (
              <div className="pj-dual-empty-box">
                <p>{t('pj.dual.onlyOneCandidate')}</p>
              </div>
            )
          }
        />
      </div>
    </section>
  );
}
