/**
 * Project Quality Intelligence V1 — Slide-Over Evidence & Diagnostic Inspector (<dialog>)
 *
 * Implements:
 * - On-demand item logs (`GET /items/:id/evidence`, never preloaded for tables)
 * - Exact native identity (`testCaseId`, `codeRef`, `testCaseHash`) + all item attributes
 * - Full ambiguity preservation (lists EVERY sibling record sharing a duplicate `testCaseId` in launch & history — DI-04, FR-03)
 * - Complete Retry Attempt Breakdown (Attempt 1..N status + duration, final vs cumulative, retry overhead — PD-DI-26, PD-DI-27)
 * - Post-filtered cohort history grid with hash-collision filter disclosure
 * - Diagnostic launch & missed governed window inspection
 * - Accessible modal <dialog> with Escape close & focus restoration to trigger
 */
import { useEffect, useRef, useState } from 'react';
import type {
  EvidenceHistoryEntry,
  ItemEvidenceDto,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  ReportingGapInfo,
} from '../../domain/projectTypes';
import { launchUrl, projectLaunchesUrl, testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink, Icon } from '../../components/primitives';
import {
  formatCohortTileShort,
  formatDiagnosticExclusionReason,
  formatLeafStatus,
  formatReportingGapDetail,
} from '../i18nFormat';
import { fmtCount, fmtDurationMs, fmtShortDate, fmtShortDateTime, hasDistinctRawName } from '../state';
import { formatEvidenceLogsText, formatLogTimestamp } from '../searchLogic';

export interface CaseNavEntry {
  launchId: number;
  itemId: number;
  baselineId?: number | null;
  /** Stable DOM element id of the originating table/feed row so Esc restores focus to the current row. */
  rowDomId?: string;
  label?: string;
}

export type InspectorTarget =
  | { kind: 'case'; launchId: number; itemId: number; baselineId?: number | null; rowDomId?: string }
  | { kind: 'diagnostic'; launch: ProjectLaunchSummary }
  | { kind: 'gap'; gap: ReportingGapInfo };

export const DEFAULT_VISIBLE_HISTORY_RUNS = 10;

/**
 * Returns true if the keyboard event originated from a text input, select, or contentEditable
 * region so `J`/`K` drawer navigation never hijacks typing.
 */
export function isEditableKeyTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === 'function' && el.closest('[contenteditable="true"], [role="textbox"]')) {
    return true;
  }
  return false;
}

/**
 * Strict physical-identity guard ensuring a stale or out-of-order response from an earlier
 * case never renders inside the inspector after rapid Previous/Next or J/K switching.
 */
export function isMatchingEvidenceResponse(
  target: InspectorTarget | null,
  evidence: ItemEvidenceDto | null,
): evidence is ItemEvidenceDto {
  if (!target || target.kind !== 'case' || !evidence) return false;
  return evidence.launchId === target.launchId && evidence.item.itemId === target.itemId;
}

/**
 * Selects the most recent `limit` (8–10) history entries by default while ensuring the
 * currently inspected launch remains visible if older than the trailing window.
 */
export function selectRecentHistoryEntries(
  history: readonly EvidenceHistoryEntry[],
  currentLaunchId: number,
  limit = DEFAULT_VISIBLE_HISTORY_RUNS,
): EvidenceHistoryEntry[] {
  if (history.length <= limit) return [...history];
  const isDescending =
    history.length >= 2 && history[0].launchId > history[history.length - 1].launchId;
  if (isDescending) {
    const recent = history.slice(0, limit);
    if (recent.some((h) => h.launchId === currentLaunchId)) return recent;
    const curIdx = history.findIndex((h) => h.launchId === currentLaunchId);
    if (curIdx >= 0) return history.slice(curIdx, Math.min(history.length, curIdx + limit));
    return recent;
  }
  const recent = history.slice(-limit);
  if (recent.some((h) => h.launchId === currentLaunchId)) return recent;
  const curIdx = history.findIndex((h) => h.launchId === currentLaunchId);
  if (curIdx >= 0) return history.slice(Math.max(0, curIdx - limit + 1), curIdx + 1);
  return recent;
}

export interface EvidenceInspectorProps {
  target: InspectorTarget | null;
  overview: ProjectOverviewDto;
  evidence: ItemEvidenceDto | null;
  loading: boolean;
  error: string | null;
  currentBaselineId: number | null;
  onClose: () => void;
  onRetryEvidence: () => void;
  onComparePair: (baseId: number, candId: number) => void;
  /** Ordered case list matching active workspace filters and sort order (UX 2). */
  navList?: readonly CaseNavEntry[];
  /** Navigate to another case in `navList` (Previous/Next or J/K). */
  onNavigateCase?: (entry: CaseNavEntry) => void;
  /** Optional explicit IANA timezone override (defaults to viewer browser timezone). */
  timeZone?: string;
}

export function EvidenceInspector(props: EvidenceInspectorProps) {
  const {
    target,
    overview,
    evidence,
    loading,
    error,
    currentBaselineId,
    onClose,
    onRetryEvidence,
    onComparePair,
    navList = [],
    onNavigateCase,
    timeZone,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const lastRowDomIdRef = useRef<string | null>(null);
  const [logsCopied, setLogsCopied] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [boundaryNote, setBoundaryNote] = useState<'start' | 'end' | null>(null);

  // Guard against stale/out-of-order responses belonging to a different case during rapid switching
  const matchedEvidence = isMatchingEvidenceResponse(target, evidence) ? evidence : null;

  const currentNavIndex =
    target?.kind === 'case' && navList.length > 0
      ? navList.findIndex((e) => e.launchId === target.launchId && e.itemId === target.itemId)
      : -1;
  const hasCaseNav = target?.kind === 'case' && currentNavIndex >= 0 && navList.length > 0 && Boolean(onNavigateCase);
  const canPrev = hasCaseNav && currentNavIndex > 0;
  const canNext = hasCaseNav && currentNavIndex < navList.length - 1;

  useEffect(() => {
    if (target?.kind === 'case') {
      const fromNav = currentNavIndex >= 0 ? navList[currentNavIndex]?.rowDomId : undefined;
      lastRowDomIdRef.current = target.rowDomId ?? fromNav ?? lastRowDomIdRef.current;
    } else if (!target) {
      // Cleared after close focus restoration runs below
    } else {
      lastRowDomIdRef.current = null;
    }
  }, [target, currentNavIndex, navList]);

  useEffect(() => {
    setLogsCopied(false);
    setHistoryExpanded(false);
    setBoundaryNote(null);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [target?.kind, target?.kind === 'case' ? `${target.launchId}:${target.itemId}` : null]);

  const stepCase = (delta: -1 | 1) => {
    if (!hasCaseNav || !onNavigateCase) return;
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

  // J / K shortcuts for rapid case-to-case investigation (ignoring editable inputs & modifiers)
  useEffect(() => {
    if (!hasCaseNav) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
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

  const handleCopyLogs = async () => {
    if (!matchedEvidence || matchedEvidence.logs.length === 0) return;
    const text = formatEvidenceLogsText(
      matchedEvidence.logs,
      dateFmt,
      timeZone,
      matchedEvidence.item.startTime,
    );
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
      setLogsCopied(true);
      window.setTimeout(() => setLogsCopied(false), 1800);
    } catch {
      // Clipboard blocked in sandboxed iframe: degrade silently without throwing.
    }
  };

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;

    if (target) {
      if (!dlg.open) {
        prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dlg.showModal();
        window.setTimeout(() => titleRef.current?.focus({ preventScroll: true }), 10);
      }
    } else if (dlg.open) {
      dlg.close();
      const rowId = lastRowDomIdRef.current;
      lastRowDomIdRef.current = null;
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      window.setTimeout(() => {
        const currentRow = rowId ? document.getElementById(rowId) : null;
        if (currentRow && document.contains(currentRow)) {
          currentRow.scrollIntoView?.({ block: 'nearest' });
          currentRow.focus({ preventScroll: true });
        } else if (prev && prev !== document.body && document.contains(prev)) {
          prev.focus({ preventScroll: true });
        } else {
          document.getElementById('pj-main')?.focus({ preventScroll: true });
        }
      }, 0);
    }
  }, [target]);

  // Restore focus when native Escape cancels the dialog
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    dlg.addEventListener('cancel', onCancel);
    return () => dlg.removeEventListener('cancel', onCancel);
  }, [onClose]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="pj-drawer"
      aria-labelledby="pj-drawer-title"
      onClick={handleBackdropClick}
    >
      {target?.kind === 'diagnostic' && (
        <>
          <header className="pj-drawer-head diagnostic">
            <div>
              <span className="pj-eyebrow" style={{ color: 'var(--critical)' }}>
                {t('pj.insp.diagEyebrow')}
              </span>
              <h2 id="pj-drawer-title" ref={titleRef} tabIndex={-1}>
                #{target.launch.launchId} · {target.launch.name}
              </h2>
              <p className="pj-case-title">
                {fmtShortDateTime(target.launch.startTime, dateFmt)} · {formatLeafStatus(target.launch.status, t)} (
                {target.launch.mode})
              </p>
            </div>
            <button type="button" className="btn btn--sm" onClick={onClose}>
              {t('cx.closeBtn')} <Icon name="close" size={12} />
            </button>
          </header>

          <div className="pj-drawer-body">
            <div className="pj-drawer-box diag">
              <span className="pj-eyebrow" style={{ color: 'var(--critical)', display: 'block', marginBottom: 4 }}>
                {t('pj.insp.whyExcluded')}
              </span>
              <p style={{ fontSize: 12.5 }}>{formatDiagnosticExclusionReason(target.launch, t)}</p>
            </div>

            <div className="pj-drawer-box">
              <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 8 }}>
                {t('pj.insp.execFacts')}
              </span>
              <div className="pj-kv-grid three num">
                <div className="pj-kv">
                  <span>{t('pj.insp.status')}</span>
                  <strong className={target.launch.diagnosticKind === 'interrupted' ? 'pj-neg' : ''}>
                    {formatLeafStatus(target.launch.status, t)}
                  </strong>
                </div>
                <div className="pj-kv">
                  <span>{t('pj.insp.observedCases')}</span>
                  <strong>{fmtCount(target.launch.counts.total)}</strong>
                </div>
                <div className="pj-kv">
                  <span>{t('pj.st.wallClockLabel')}</span>
                  <strong>{fmtDurationMs(target.launch.wallClockDurationMs)}</strong>
                </div>
                <div className="pj-kv">
                  <span>{t('pj.status.passed')}</span>
                  <strong>{fmtCount(target.launch.counts.passed)}</strong>
                </div>
                <div className="pj-kv">
                  <span>{t('pj.insp.nativeFailed')}</span>
                  <strong className={target.launch.counts.failed > 0 ? 'pj-neg' : ''}>
                    {fmtCount(target.launch.counts.failed)}
                  </strong>
                </div>
                <div className="pj-kv">
                  <span>{t('pj.insp.formalPassRate')}</span>
                  <strong>{t('pj.cp.withheld')}</strong>
                </div>
              </div>
              {target.launch.diagnosticKind === 'interrupted' && (
                <p className="pj-sig-detail" style={{ marginTop: 8 }}>
                  {t('pj.insp.interruptedFoldNote')}
                </p>
              )}
            </div>

            <div className="pj-drawer-actions">
              <ExternalLink
                className="btn btn--primary"
                href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, target.launch.launchId)}
              >
                {t('pj.insp.openLaunchRp', { id: target.launch.launchId })}
              </ExternalLink>
              {currentBaselineId && currentBaselineId !== target.launch.launchId && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    onClose();
                    onComparePair(currentBaselineId, target.launch.launchId);
                  }}
                >
                  {t('pj.insp.diagDiffVs', { id: currentBaselineId })}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      {target?.kind === 'gap' && (
        <>
          <header className="pj-drawer-head diagnostic gap-head">
            <div>
              <span className="pj-eyebrow" style={{ color: 'var(--attention)' }}>
                {t('pj.insp.gapEyebrow')}
              </span>
              <h2 id="pj-drawer-title" ref={titleRef} tabIndex={-1}>
                {t('pj.insp.gapTitle', { date: fmtShortDate(target.gap.date, dateFmt) })}
              </h2>
              <p className="pj-case-title">
                {t('pj.insp.gapMeta', {
                  cadence: target.gap.cadenceHours,
                  grace: target.gap.graceHours,
                })}
              </p>
            </div>
            <button type="button" className="btn btn--sm" onClick={onClose}>
              {t('cx.closeBtn')} <Icon name="close" size={12} />
            </button>
          </header>

          <div className="pj-drawer-body">
            <div className="pj-drawer-box warn">
              <span className="pj-eyebrow" style={{ color: 'var(--attention)', display: 'block', marginBottom: 4 }}>
                {t('pj.insp.gapExplanation')}
              </span>
              <p style={{ fontSize: 12.5 }}>{formatReportingGapDetail(target.gap, t)}</p>
            </div>
            <div className="pj-drawer-box">
              <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 5 }}>
                {t('pj.insp.analyticalPolicy')}
              </span>
              <p style={{ fontSize: 12, color: 'var(--ink-2)' }}>{t('pj.insp.gapPolicyBody')}</p>
            </div>
            <div className="pj-drawer-actions">
              <ExternalLink
                className="btn btn--primary"
                href={projectLaunchesUrl(overview.rpBaseUrl, overview.rpVersion, overview.project)}
              >
                {t('link.allLaunchesOf', { project: overview.project })}
              </ExternalLink>
            </div>
          </div>
        </>
      )}

      {target?.kind === 'case' && (
        <>
          <header className="pj-drawer-head">
            <div style={{ minWidth: 0, flex: '1 1 auto' }}>
              <div className="pj-drawer-eyebrow-row">
                <span className="pj-eyebrow">
                  {t('pj.insp.caseEyebrow', { id: target.launchId })}
                  {matchedEvidence?.item.startTime && (
                    <>
                      {' · '}
                      <span className="mono" title={matchedEvidence.item.startTime}>
                        {fmtShortDateTime(matchedEvidence.item.startTime, dateFmt, timeZone)}
                      </span>
                    </>
                  )}
                </span>
                {hasCaseNav && (
                  <div className="pj-drawer-nav" role="group" aria-label={t('pj.insp.navAria')}>
                    <span className="pj-drawer-nav-pos num" data-testid="inspector-nav-pos">
                      {t('pj.insp.navPosition', {
                        current: currentNavIndex + 1,
                        total: navList.length,
                      })}
                    </span>
                    <button
                      type="button"
                      className="btn btn--sm pj-nav-step-btn"
                      data-testid="inspector-prev"
                      disabled={!canPrev}
                      title={t('pj.insp.prevTitle')}
                      aria-label={t('pj.insp.prevAria')}
                      onClick={() => stepCase(-1)}
                    >
                      ↑ {t('pj.insp.prev')}
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm pj-nav-step-btn"
                      data-testid="inspector-next"
                      disabled={!canNext}
                      title={t('pj.insp.nextTitle')}
                      aria-label={t('pj.insp.nextAria')}
                      onClick={() => stepCase(1)}
                    >
                      ↓ {t('pj.insp.next')}
                    </button>
                  </div>
                )}
              </div>
              {hasCaseNav && (boundaryNote || !canPrev || !canNext) && (
                <div className="pj-drawer-nav-status" role="status" aria-live="polite" data-testid="inspector-nav-boundary">
                  {boundaryNote === 'start' || (!canPrev && navList.length > 1)
                    ? t('pj.insp.atStart')
                    : boundaryNote === 'end' || (!canNext && navList.length > 1)
                      ? t('pj.insp.atEnd')
                      : navList.length === 1
                        ? t('pj.insp.onlyItem')
                        : null}
                  {' · '}
                  <span className="mono">J / K</span>
                </div>
              )}
              <h2 id="pj-drawer-title" ref={titleRef} tabIndex={-1}>
                {matchedEvidence
                  ? matchedEvidence.item.displayName
                  : navList[currentNavIndex]?.label || t('pj.insp.loadingTitle')}
                {matchedEvidence?.item.paramsLabel && (
                  <span className="mono pj-muted"> [{matchedEvidence.item.paramsLabel}]</span>
                )}
              </h2>
              {matchedEvidence && (
                <>
                  {hasDistinctRawName(matchedEvidence.item.displayName, matchedEvidence.item.name) && (
                    <p className="pj-case-title">{matchedEvidence.item.name}</p>
                  )}
                  <div className="pj-insp-meta-row" data-testid="inspector-meta-row">
                    <span className="pj-insp-meta-item">
                      <em>testCaseId</em>
                      {matchedEvidence.item.testCaseId ? (
                        <span className="mono">{matchedEvidence.item.testCaseId}</span>
                      ) : (
                        <span className="pj-warn">{t('pj.id.missingFull')}</span>
                      )}
                    </span>
                    {matchedEvidence.item.codeRef && (
                      <span className="pj-insp-meta-item">
                        <em>codeRef</em>
                        <span className="mono">{matchedEvidence.item.codeRef}</span>
                      </span>
                    )}
                    {matchedEvidence.item.testCaseHash !== null && (
                      <span className="pj-insp-meta-item">
                        <em>hash</em>
                        <span className="mono">{matchedEvidence.item.testCaseHash}</span>
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
            <button type="button" className="btn btn--sm" onClick={onClose}>
              {t('cx.closeBtn')} <Icon name="close" size={12} />
            </button>
          </header>

          <div className="pj-drawer-body" ref={bodyRef}>
            {(loading || !matchedEvidence) && !error ? (
              <div className="pj-skel-rows" style={{ padding: 0 }} aria-busy="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="pj-skel pj-skel-row" />
                ))}
              </div>
            ) : error ? (
              <div className="pj-notice danger" role="alert">
                <span>{error}</span>
                <button type="button" className="btn btn--sm" onClick={onRetryEvidence}>
                  {t('error.retry')}
                </button>
              </div>
            ) : matchedEvidence ? (() => {
              const firstErrorLog = matchedEvidence.logs.find((l) => {
                const lv = (l.level || '').toUpperCase();
                return lv === 'ERROR' || lv === 'FATAL';
              });
              const primaryErrorText =
                firstErrorLog?.message?.trim() ||
                matchedEvidence.item.defect?.comment?.trim() ||
                null;
              const visibleHistory = historyExpanded
                ? matchedEvidence.history
                : selectRecentHistoryEntries(
                    matchedEvidence.history,
                    matchedEvidence.launchId,
                    DEFAULT_VISIBLE_HISTORY_RUNS,
                  );
              const hiddenHistoryCount = matchedEvidence.history.length - visibleHistory.length;

              return (
              <>
                {/* 1. Status, Native Defect & Error Summary (UX 1: logs & error first!) */}
                <div
                  className={`pj-drawer-box ${matchedEvidence.item.isAmbiguousInLaunch || !matchedEvidence.item.testCaseId ? 'warn' : 'wash'}`}
                  data-testid="inspector-error-summary"
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                    <span className={`pj-pill ${matchedEvidence.item.status.toLowerCase()}`}>
                      {formatLeafStatus(matchedEvidence.item.status, t)}
                    </span>
                    {matchedEvidence.item.defect && (
                      <span className={`pj-def-tag ${matchedEvidence.item.defect.typeRef}`}>
                        {matchedEvidence.item.defect.shortName} · {matchedEvidence.item.defect.longName}
                      </span>
                    )}
                    {matchedEvidence.item.retryRecovered && (
                      <span className="pj-pill unknown_history">
                        {t('pj.st.retryRecoveredBadge', { att: matchedEvidence.item.attemptCount })}
                      </span>
                    )}
                    {matchedEvidence.item.retryExhausted && (
                      <span className="pj-pill failed">
                        {t('pj.st.retryExhaustedBadge', { att: matchedEvidence.item.attemptCount })}
                      </span>
                    )}
                  </div>
                  {primaryErrorText && (
                    <div className="pj-drawer-error-callout" data-testid="inspector-error-callout">
                      <span className="pj-eyebrow" style={{ color: 'var(--critical)' }}>
                        {t('pj.insp.errorSummary')}
                      </span>
                      <p className="mono">{primaryErrorText}</p>
                    </div>
                  )}
                  <div className="pj-kv-grid three num" style={{ marginTop: 6 }}>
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
                </div>

                {/* 2. On-Demand Execution Log Excerpt + Direct Native ReportPortal Link ABOVE Run History (UX 1) */}
                <div data-testid="inspector-primary-evidence">
                  <div className="pj-insp-log-head">
                    <div className="pj-insp-section-head">
                      <span className="pj-eyebrow muted">{t('pj.insp.logTitle')}</span>
                      {matchedEvidence.logs.length > 0 && (
                        <button
                          type="button"
                          className="btn btn--sm pj-copy-btn"
                          data-testid="inspector-copy-logs"
                          onClick={handleCopyLogs}
                        >
                          {logsCopied ? t('pj.insp.copied') : t('pj.insp.copySnippet')}
                        </button>
                      )}
                    </div>
                    <p className="pj-grp-meta">{t('pj.insp.logRpNote')}</p>
                  </div>
                  <div className="pj-log-box" data-testid="inspector-log-box">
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
                      t('pj.insp.noLogs')
                    )}
                  </div>

                  {/* Direct Native ReportPortal Evidence Actions right below logs */}
                  <div className="pj-drawer-actions" style={{ marginTop: 10 }} data-testid="inspector-rp-actions">
                    <ExternalLink
                      className="btn btn--primary"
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
                      className="btn"
                      href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, matchedEvidence.launchId)}
                    >
                      {t('pj.insp.openLaunchRp', { id: matchedEvidence.launchId })}
                    </ExternalLink>
                    {matchedEvidence.baselineLaunchId && matchedEvidence.baselineLaunchId !== matchedEvidence.launchId && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          onClose();
                          onComparePair(matchedEvidence.baselineLaunchId!, matchedEvidence.launchId);
                        }}
                      >
                        {t('pj.feed.fullDiff')}
                      </button>
                    )}
                  </div>
                </div>

                {/* 3. Post-filtered Cohort History Grid (UX 1: recent 10 runs by default, expandable full history, preserves baseline selection) */}
                {matchedEvidence.history.length > 0 && (
                  <div data-testid="inspector-cohort-history">
                    <div className="pj-insp-section-head">
                      <span className="pj-eyebrow muted">{t('pj.insp.historyTitle')}</span>
                      <span className="pj-grp-meta">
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
                    <p className="pj-insp-cue" data-testid="inspector-cohort-cue">
                      {t('pj.insp.cohortCompareCue', { id: matchedEvidence.launchId })}
                    </p>
                    <div className="pj-drawer-hist-grid">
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
                                onClose();
                                onComparePair(
                                  Math.min(h.launchId, matchedEvidence.launchId),
                                  Math.max(h.launchId, matchedEvidence.launchId),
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
                          data-testid="inspector-history-toggle"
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
                  </div>
                )}

                {/* 4. Baseline vs Candidate Evidence */}
                {matchedEvidence.baselineLaunchId && matchedEvidence.baselineLaunchId !== matchedEvidence.launchId && (
                  <div className="pj-drawer-box">
                    <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 7 }}>
                      {t('pj.insp.baseVsCand')}
                    </span>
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
                          {formatLeafStatus(matchedEvidence.item.status, t)} · {fmtDurationMs(matchedEvidence.item.finalDurationMs)}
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

                {/* 5. Ambiguous Launch Siblings (DI-04, FR-03 — ALL records preserved!) */}
                {matchedEvidence.ambiguousLaunchRecords.length > 1 && (
                  <div className="pj-drawer-box warn">
                    <span className="pj-eyebrow" style={{ color: 'var(--attention)', display: 'block', marginBottom: 6 }}>
                      {t('pj.insp.ambigLaunchTitle', { n: matchedEvidence.ambiguousLaunchRecords.length })}
                    </span>
                    {matchedEvidence.ambiguousLaunchRecords.map((rec) => (
                      <div
                        key={rec.itemId}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          padding: '5px 0',
                          borderBottom: '1px dashed var(--amber-border)',
                        }}
                      >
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

                {/* 6. Retry Attempt Breakdown (PD-DI-26, PD-DI-27) */}
                {matchedEvidence.item.retries.length > 0 && (
                  <div className="pj-drawer-box">
                    <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 6 }}>
                      {t('pj.insp.retriesTitle', { n: matchedEvidence.item.attemptCount })}
                    </span>
                    {matchedEvidence.item.retries.map((r, idx) => (
                      <div
                        key={r.id || idx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '4px 0',
                          borderBottom: '1px solid var(--line)',
                          fontSize: 12,
                        }}
                      >
                        <span className="mono">
                          {t('pj.insp.attemptNum', { n: idx + 1 })} · <b>{formatLeafStatus(r.status, t)}</b>
                        </span>
                        <span className="mono pj-muted">{fmtDurationMs(r.durationMs)}</span>
                      </div>
                    ))}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '5px 0 0',
                        fontSize: 12,
                        fontWeight: 630,
                      }}
                    >
                      <span className="mono">
                        {t('pj.insp.attemptFinal', { n: matchedEvidence.item.attemptCount })} ·{' '}
                        {formatLeafStatus(matchedEvidence.item.status, t)}
                      </span>
                      <span className="mono">{fmtDurationMs(matchedEvidence.item.finalDurationMs)}</span>
                    </div>
                  </div>
                )}

                {/* 7. Item-Level Native Attributes & Bare Tags */}
                <div className="pj-attr-list" aria-label={t('pj.insp.attrsAria')}>
                  {Object.entries(matchedEvidence.item.attributes).length > 0 || (matchedEvidence.item.tags && matchedEvidence.item.tags.length > 0) ? (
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
              </>
              );
            })() : null}
          </div>
        </>
      )}
    </dialog>
  );
}
