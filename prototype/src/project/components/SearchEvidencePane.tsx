/**
 * Search-Preview Evidence Inspector Pane (`mode=search_preview`).
 *
 * Implements:
 * - Decision `3f`: On-demand bounded logs preview ABOVE tags (`loaded` / `empty` / `unavailable`,
 *   newest-first `logTime,DESC` order indicator, explicit truncation pill, Wrap / No wrap toggle,
 *   horizontal scroll right-edge fade gradient, Copy logs button with "Copied" feedback)
 * - Decision `3g` / `DIV-09`: Honest page-local sibling panel ("On this page only — full-launch
 *   duplicate check omitted in fast preview") with `View` jump button
 * - `FINAL-07`: Target-Mismatch Banner (`role="alert"`, AAA `REQUESTED` badge, `STILL SHOWING` row,
 *   `Skip to next available →`, `Stay on Row M`, `Close preview`, dashed `.fte-retained-frame`)
 * - `FINAL-08`: Calm inline status + timing ribbon (`Duration X · Single attempt` when `!hasRetries`;
 *   `Final / Cumulative / Overhead` + native retry attempt list only when `hasRetries`)
 * - `UX-POLISH-01`: `data-evidence-density="compact|rich|expand"` inner reading measure
 *   (`800px` / `980px` / full 2-col) with rock-steady outer Split divider & slim zero-log placeholder
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ExecutionSearchItemDto,
  SearchPreviewEvidenceResponseDto,
} from '../../domain/searchTypes';
import { launchUrl, testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink, Icon } from '../../components/primitives';
import { fmtCount, fmtDurationMs, fmtShortDateTime, hasDistinctRawName } from '../state';
import {
  classifyEvidenceDensity,
  COMPACT_META_TWOCOL_MIN,
  EXPAND_TWOCOL_MIN,
  findPageLocalSiblings,
  flattenItemTags,
  flattenLaunchTags,
  formatLogTimestamp,
  formatTagParts,
  type SearchDraftQuery,
  type SearchLayoutMode,
} from '../searchLogic';

export interface ActiveSearchDetail {
  evidence: SearchPreviewEvidenceResponseDto;
  idxOnPage: number;
  rowNumber: number;
  rpItemUrl: string;
  rpLaunchUrl: string;
}

export interface InspectorStepErrorState {
  launchId: number;
  itemId: number;
  testCaseId: string | null;
  name: string | null;
  idxOnPage: number;
  rowNumber: number;
  code: string;
  direction: -1 | 1;
  rpItemUrl: string;
}

export interface SearchEvidencePaneProps {
  project: string;
  rpBaseUrl: string;
  rpVersion: string;
  layoutMode: Exclude<SearchLayoutMode, 'browse'>;
  canSplit: boolean;
  canvasWidth: number;
  page: number;
  pageRows: readonly ExecutionSearchItemDto[];
  rowErrors: ReadonlyMap<string, string>;
  appliedQuery: SearchDraftQuery | null;
  isDirty: boolean;
  detail: ActiveSearchDetail | null;
  loading: boolean;
  skipping: boolean;
  stepError: InspectorStepErrorState | null;
  hasAvailableInDirection: boolean;
  onBack: () => void;
  onStep: (delta: -1 | 1) => void;
  onSetExpand: (expand: boolean) => void;
  onSkipToAvailable: (delta: -1 | 1) => void;
  onDismissStepError: () => void;
  onViewSibling: (row: ExecutionSearchItemDto, idxOnPage: number) => void;
  mismatchBannerRef: React.RefObject<HTMLDivElement>;
  titleRef: React.RefObject<HTMLHeadingElement>;
}

function LockIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

function WarnIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.2 14.2 13H1.8L8 2.2Z" />
      <path d="M8 6.3v3.2M8 11.4v.01" />
    </svg>
  );
}

export function formatSearchItemError(code: string, itemId: number, launchId: number): string {
  switch (code) {
    case 'item_forbidden':
      return t('search.err.item_forbidden', { itemId });
    case 'target_not_found':
      return t('search.err.target_not_found', { itemId });
    case 'target_launch_mismatch':
      return t('search.err.target_launch_mismatch', { itemId, launchId });
    case 'target_not_statistical_leaf':
      return t('search.err.target_not_statistical_leaf', { itemId });
    case 'target_excluded_launch':
      return t('search.err.target_excluded_launch', { itemId });
    case 'native_only':
      return t('search.err.native_only', { itemId });
    default:
      return t('search.err.transient', { itemId });
  }
}

function resolveDashboardExclusionKey(
  lc: SearchPreviewEvidenceResponseDto['launchContext'],
): string | null {
  if (lc.diagnosticKind === 'interrupted' || lc.status === 'INTERRUPTED') {
    return 'search.insp.excl.interrupted';
  }
  if (lc.diagnosticKind === 'adhoc') return 'search.insp.excl.adhoc';
  if (lc.scopeId === 'obs:unmatched') return 'search.insp.excl.unmatched';
  if (lc.inOverviewWindow === false) return 'search.insp.excl.outsideWindow';
  if (!lc.qualified || lc.diagnosticKind === 'excluded') return 'search.insp.excl.excluded';
  return null;
}

function renderFormattedTag(raw: string) {
  const parts = formatTagParts(raw);
  if (parts.isBare || !parts.key) return <span>{parts.value}</span>;
  return (
    <span>
      {parts.key}:<b>{parts.value}</b>
    </span>
  );
}

export function SearchEvidencePane(props: SearchEvidencePaneProps) {
  const {
    project,
    rpBaseUrl,
    rpVersion,
    layoutMode,
    canSplit,
    canvasWidth,
    page,
    pageRows,
    rowErrors,
    appliedQuery,
    isDirty,
    detail,
    loading,
    skipping,
    stepError,
    hasAvailableInDirection,
    onBack,
    onStep,
    onSetExpand,
    onSkipToAvailable,
    onDismissStepError,
    onViewSibling,
    mismatchBannerRef,
    titleRef,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const [logWrap, setLogWrap] = useState(true);
  const [logsCopied, setLogsCopied] = useState(false);
  const [logOverflowX, setLogOverflowX] = useState(false);
  const [paneWidth, setPaneWidth] = useState(0);

  const paneRef = useRef<HTMLElement>(null);
  const logBodyRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLogsCopied(false);
  }, [detail?.evidence.physicalKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Measure inspector pane width for UX-POLISH-01 compact 2-col tag+suite pairing
  useEffect(() => {
    const el = paneRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setPaneWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    });
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [layoutMode]);

  const evidence = detail?.evidence ?? null;
  const isExpand = layoutMode === 'expand';
  const isTwoColExpand = isExpand && canvasWidth >= EXPAND_TWOCOL_MIN;

  const density = useMemo(() => {
    if (!evidence) return isExpand ? 'expand' : 'rich';
    return classifyEvidenceDensity(evidence, isExpand);
  }, [evidence, isExpand]);

  const compactTwoColMeta = density === 'compact' && paneWidth >= COMPACT_META_TWOCOL_MIN;

  // Sync horizontal overflow fade gradient on `.fte-log-body` when `No wrap` is enabled
  useEffect(() => {
    const body = logBodyRef.current;
    if (!body || logWrap) {
      setLogOverflowX(false);
      return;
    }
    const check = () => {
      setLogOverflowX(body.scrollLeft + body.clientWidth < body.scrollWidth - 2);
    };
    check();
    body.addEventListener('scroll', check, { passive: true });
    return () => body.removeEventListener('scroll', check);
  }, [logWrap, evidence?.physicalKey, evidence?.logs.length, paneWidth, layoutMode]);

  const appliedLaunchSet = useMemo(() => new Set(appliedQuery?.lattr ?? []), [appliedQuery]);
  const appliedCaseSet = useMemo(() => new Set(appliedQuery?.iattr ?? []), [appliedQuery]);

  const pageSiblings = useMemo(() => {
    if (!evidence) return [];
    return findPageLocalSiblings(pageRows, {
      launchId: evidence.launchId,
      testCaseId: evidence.item.testCaseId,
    });
  }, [evidence, pageRows]);

  const caseTags = useMemo(() => (evidence ? flattenItemTags(evidence.item) : []), [evidence]);
  const launchTags = useMemo(
    () => (evidence ? flattenLaunchTags(evidence.launchContext) : []),
    [evidence],
  );

  const handleCopyLogs = async () => {
    if (!evidence || evidence.logs.length === 0) return;
    const text = evidence.logs
      .map((lg) => {
        const ts = formatLogTimestamp(lg.time, dateFmt).display;
        return `[${(lg.level || 'INFO').toUpperCase()}] ${ts ? `${ts} ` : ''}${lg.message}`;
      })
      .join('\n');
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
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setLogsCopied(false), 1800);
    } catch {
      // Clipboard blocked inside restricted iframe — degrade silently.
    }
  };

  const totalOnPage = pageRows.length;
  const curIdx = detail?.idxOnPage ?? -1;
  const canPrev = !skipping && ((curIdx > 0) || Boolean(stepError && stepError.idxOnPage > 0));
  const canNext =
    !skipping &&
    ((curIdx >= 0 && curIdx < totalOnPage - 1) ||
      Boolean(stepError && stepError.idxOnPage < totalOnPage - 1));

  const resolvedItemUrl =
    detail?.rpItemUrl ||
    (evidence
      ? evidence.nativeItemUrl ||
        testItemUrl(rpBaseUrl, rpVersion, project, evidence.launchId, evidence.item.itemId, evidence.item.pathItemIds)
      : '');
  const resolvedLaunchUrl =
    detail?.rpLaunchUrl ||
    (evidence
      ? evidence.nativeLaunchUrl || launchUrl(rpBaseUrl, rpVersion, project, evidence.launchId)
      : '');

  const anyEntryTruncated = Boolean(
    evidence &&
      (evidence.logsTruncated ||
        (evidence.logsTotalCount !== null && evidence.logsTotalCount > evidence.logs.length) ||
        evidence.logs.some((l) => Boolean(l.truncated))),
  );

  const exclusionKey = evidence ? resolveDashboardExclusionKey(evidence.launchContext) : null;
  const launchPip = t('search.flt.launchShort');
  const casePip = t('search.flt.caseShort');

  const logSection = evidence ? (
    evidence.logsStatus === 'unavailable' ? (
      <section className="fte-insp-box is-danger fte-insp-measure" aria-label={t('search.insp.logsTitle')}>
        <div className="fte-insp-section-h" style={{ color: 'var(--critical)' }}>
          <span>{t('search.insp.logsTitle')}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
          <span>{t('search.insp.logUnavailable')}</span>
          {resolvedItemUrl && (
            <ExternalLink className="fte-btn-xs fte-btn-xs--danger" href={resolvedItemUrl}>
              {t('search.row.openRp')}
            </ExternalLink>
          )}
        </div>
      </section>
    ) : evidence.logsStatus === 'empty' || evidence.logs.length === 0 ? (
      <section className="fte-log-empty fte-insp-measure" data-testid="fte-log-empty" aria-label={t('search.insp.logsTitle')}>
        <span>{t('search.insp.logsEmpty')}</span>
        <span className="mono" style={{ fontSize: 10.5 }}>{t('search.insp.logsTitle')}</span>
      </section>
    ) : (
      <section className="fte-log-card fte-insp-measure" aria-label={t('search.insp.logsTitle')}>
        <div className="fte-log-head">
          <span className="fte-log-meta">
            <span>{t('search.insp.logsTitle')}</span>
            <span className="fte-log-cnt">
              {evidence.logsTotalCount !== null && evidence.logsTotalCount > evidence.logs.length
                ? t('search.insp.logEntriesOf', {
                    shown: fmtCount(evidence.logs.length),
                    total: fmtCount(evidence.logsTotalCount),
                  })
                : t('search.insp.logEntries', { n: evidence.logs.length })}
            </span>
            <span className="fte-log-order">· {t('search.insp.logNewestFirst')}</span>
            {anyEntryTruncated && (
              <span className="fte-log-trunc" data-testid="fte-log-truncated-badge">
                {t('search.insp.logTruncated')}
              </span>
            )}
          </span>
          <span className="fte-log-actions">
            <button
              type="button"
              className="fte-log-btn"
              data-testid="fte-log-wrap-toggle"
              aria-pressed={logWrap}
              onClick={() => setLogWrap((prev) => !prev)}
            >
              {logWrap ? t('search.insp.logWrap') : t('search.insp.logNoWrap')}
            </button>
            <button
              type="button"
              className="fte-log-btn"
              data-testid="fte-log-copy-btn"
              onClick={() => void handleCopyLogs()}
            >
              {logsCopied ? t('search.insp.copied') : t('search.insp.copyLogs')}
            </button>
          </span>
        </div>
        <div
          className={`fte-log-scroll-wrap${logOverflowX ? ' has-overflow-x' : ''}`}
          data-log-scroll-wrap=""
        >
          <div
            ref={logBodyRef}
            className={`fte-log-body ${logWrap ? 'is-wrap' : 'is-nowrap'}`}
            data-testid="fte-log-body"
          >
            {evidence.logs.map((lg, idx) => {
              const lvl = (lg.level || 'INFO').toUpperCase();
              const tone =
                lvl === 'ERROR' || lvl === 'FATAL'
                  ? ' is-err'
                  : lvl === 'WARN' || lvl === 'WARNING'
                    ? ' is-warn'
                    : '';
              const ts = formatLogTimestamp(lg.time, dateFmt);
              return (
                <div key={lg.id || idx} className={`fte-log-ln${tone}`}>
                  <span className="fte-log-ts" title={ts.title}>
                    [{lvl}]{ts.display ? ` ${ts.display}` : ''}
                  </span>
                  <span>{lg.message}</span>
                  {lg.truncated && (
                    <span className="fte-log-entry-trunc">[{t('search.insp.logTruncated')}]</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    )
  ) : null;

  const exclSection =
    evidence && exclusionKey ? (
      <div className="fte-insp-box is-stale fte-insp-measure" data-testid="fte-excl-notice">
        <div className="fte-insp-section-h" style={{ color: 'var(--stale)', marginBottom: 3 }}>
          <span>{t('search.insp.exclTitle')}</span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.4 }}>{t(exclusionKey)}</div>
      </div>
    ) : null;

  const statusRibbon = evidence ? (
    <div className={`fte-kpi-ribbon fte-insp-measure${pageSiblings.length > 1 ? ' is-warn' : ''}`}>
      <div className="fte-kpi-left">
        <span className={`fte-status-pill ${evidence.item.status}`}>
          {t(`search.st.${evidence.item.status}`)}
        </span>
        {evidence.item.defect && (
          <span className={`fte-def-tag ${evidence.item.defect.typeRef}`}>
            {evidence.item.defect.shortName} · {evidence.item.defect.longName}
          </span>
        )}
        {evidence.item.autoTiSuppressed && (
          <span className="fte-meta-badge">{t('search.insp.autoTiWithheld')}</span>
        )}
        {evidence.item.paramsLabel && (
          <span className="fte-param-pill fte-selectable">{evidence.item.paramsLabel}</span>
        )}
        {evidence.item.hasRetries && (
          <span className="fte-meta-badge">
            {t('search.row.retries', { n: evidence.item.attemptCount })}
          </span>
        )}
      </div>
      <div className="fte-kpi-metrics">
        {evidence.item.hasRetries ? (
          <>
            <span className="fte-kpi-stat">
              <span>{t('search.insp.finalDur')}</span>
              <strong>{fmtDurationMs(evidence.item.finalDurationMs)}</strong>
            </span>
            <span className="fte-kpi-stat">
              <span>{t('search.insp.cumulDur')}</span>
              <strong>{fmtDurationMs(evidence.item.cumulativeDurationMs)}</strong>
            </span>
            <span className="fte-kpi-stat">
              <span>{t('search.insp.retryOverhead')}</span>
              <strong>{fmtDurationMs(evidence.item.retryOverheadMs)}</strong>
            </span>
          </>
        ) : (
          <span className="fte-kpi-single-group">
            <span className="fte-kpi-stat">
              <span>{t('search.insp.duration')}</span>
              <strong>{fmtDurationMs(evidence.item.finalDurationMs)}</strong>
            </span>
            <span className="fte-kpi-single-note" aria-hidden="true">·</span>
            <span className="fte-kpi-single-note">{t('search.insp.singleAttempt')}</span>
          </span>
        )}
      </div>
    </div>
  ) : null;

  const retriesSection =
    evidence && evidence.item.hasRetries && evidence.item.retries.length > 0 ? (
      <section className="fte-insp-box fte-insp-measure" aria-label={t('search.insp.retriesTitle', { n: evidence.item.attemptCount })}>
        <div className="fte-insp-section-h">
          <span>{t('search.insp.retriesTitle', { n: evidence.item.attemptCount })}</span>
        </div>
        {evidence.item.retries.map((rt, idx) => {
          const stKey =
            rt.status === 'PASSED' || rt.status === 'FAILED' || rt.status === 'SKIPPED' || rt.status === 'INTERRUPTED'
              ? `search.st.${rt.status}`
              : null;
          return (
            <div key={rt.id || idx} className="fte-attempt-row">
              <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>{t('search.insp.attempt', { n: idx + 1 })}</span>
                <span className={`fte-status-pill is-sm ${rt.status}`}>
                  {stKey ? t(stKey) : rt.status}
                </span>
              </span>
              <span className="mono" style={{ color: 'var(--fte-ink-3)' }}>
                {fmtDurationMs(rt.durationMs)}
              </span>
            </div>
          );
        })}
        <div className="fte-attempt-row" style={{ fontWeight: 630 }}>
          <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span>{t('search.insp.attemptFinal', { n: evidence.item.attemptCount })}</span>
            <span className={`fte-status-pill is-sm ${evidence.item.status}`}>
              {t(`search.st.${evidence.item.status}`)}
            </span>
          </span>
          <span className="mono">{fmtDurationMs(evidence.item.finalDurationMs)}</span>
        </div>
      </section>
    ) : null;

  const tagsSection = evidence ? (
    <section
      className="fte-insp-box fte-insp-measure"
      style={{ display: 'flex', flexDirection: 'column', gap: 9 }}
    >
      <div>
        <div className="fte-insp-section-h" style={{ color: 'var(--itag-fg)' }}>
          <span>{t('search.insp.caseTagsTitle')}</span>
        </div>
        <div className="fte-tag-list">
          {caseTags.length > 0 ? (
            caseTags.map((tag) => {
              const matched = appliedCaseSet.has(tag);
              return (
                <span
                  key={tag}
                  className={`fte-tag-chip fte-tag-chip--case${matched ? ' fte-tag-matched' : ''}`}
                  title={matched ? t('search.insp.filterMatched') : tag}
                >
                  <span className="fte-pill-pip fte-pill-pip--case">{casePip}</span>
                  <span className="fte-tag-chip-text">{renderFormattedTag(tag)}</span>
                  {matched && (
                    <span className="fte-tag-matched-mark" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </span>
              );
            })
          ) : (
            <span style={{ fontSize: 11.5, color: 'var(--fte-ink-3)' }}>
              {t('search.insp.noCaseTags')}
            </span>
          )}
        </div>
      </div>

      <div style={{ paddingTop: 8, borderTop: '1px solid var(--line)' }}>
        <div className="fte-insp-section-h" style={{ color: 'var(--ltag-fg)' }}>
          <span>{t('search.insp.launchTagsTitle', { launchId: evidence.launchId })}</span>
        </div>
        <div className="fte-tag-list">
          {launchTags.length > 0 ? (
            launchTags.map((tag) => {
              const matched = appliedLaunchSet.has(tag);
              return (
                <span
                  key={tag}
                  className={`fte-tag-chip fte-tag-chip--launch${matched ? ' fte-tag-matched' : ''}`}
                  title={matched ? t('search.insp.filterMatched') : tag}
                >
                  <span className="fte-pill-pip fte-pill-pip--launch">{launchPip}</span>
                  <span className="fte-tag-chip-text">{renderFormattedTag(tag)}</span>
                  {matched && (
                    <span className="fte-tag-matched-mark" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </span>
              );
            })
          ) : (
            <span style={{ fontSize: 11.5, color: 'var(--fte-ink-3)' }}>
              {t('search.insp.noLaunchTags')}
            </span>
          )}
        </div>
      </div>
    </section>
  ) : null;

  const suiteSection =
    evidence && (evidence.item.suitePath || evidence.item.codeRef) ? (
      <section className="fte-insp-box fte-insp-measure">
        <div className="fte-insp-section-h">
          <span>{t('search.insp.suiteTitle')}</span>
        </div>
        {evidence.item.suitePath && (
          <div
            className="mono fte-selectable"
            style={{ fontSize: 11, color: 'var(--ink-2)', overflowWrap: 'anywhere', lineHeight: 1.45 }}
          >
            {evidence.item.suitePath}
          </div>
        )}
        {evidence.item.codeRef && (
          <div
            className="mono fte-selectable"
            style={{
              fontSize: 10.5,
              color: 'var(--fte-ink-3)',
              marginTop: evidence.item.suitePath ? 4 : 0,
              overflowWrap: 'anywhere',
              lineHeight: 1.4,
            }}
          >
            {evidence.item.codeRef}
          </div>
        )}
      </section>
    ) : null;

  const siblingsSection = evidence ? (
    pageSiblings.length > 1 ? (
      <section className="fte-insp-box is-warn fte-insp-measure" data-testid="fte-page-siblings">
        <div className="fte-insp-section-h" style={{ color: 'var(--attention)' }}>
          <span>
            {t('search.insp.siblingsTitle', {
              n: pageSiblings.length,
              launchId: evidence.launchId,
            })}
          </span>
        </div>
        {pageSiblings.map((sib) => {
          const isCur = sib.itemId === evidence.item.itemId;
          const sibKey = `${sib.launchId}:${sib.itemId}`;
          const sibUnavail = !sib.navigation.canInspectEvidence || rowErrors.has(sibKey);
          const sibIdx = pageRows.findIndex(
            (r) => r.launchId === sib.launchId && r.itemId === sib.itemId,
          );
          return (
            <div key={sib.physicalKey} className="fte-sib-row">
              <span className="mono" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                {isCur ? <strong>● #{sib.itemId}</strong> : `#${sib.itemId}`}
                {sib.paramsLabel && (
                  <>
                    {' '}
                    <span className="fte-param-pill">{sib.paramsLabel}</span>
                  </>
                )}
                {' · '}
                {t(`search.st.${sib.status}`)}
                {sibUnavail && (
                  <em style={{ color: 'var(--critical)', fontStyle: 'normal', marginLeft: 4 }}>
                    ({t('search.row.unavailBadge')})
                  </em>
                )}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--fte-ink-3)' }}>
                  {fmtDurationMs(sib.finalDurationMs)}
                </span>
                {isCur ? (
                  <span style={{ fontSize: 10.5, fontWeight: 640, color: 'var(--attention)' }}>
                    {t('search.insp.currentRow')}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="fte-btn-xs"
                    data-testid={`fte-view-sibling-${sib.itemId}`}
                    onClick={() => onViewSibling(sib, sibIdx)}
                  >
                    {t('search.insp.viewSibling')}
                  </button>
                )}
              </span>
            </div>
          );
        })}
        <div style={{ fontSize: 11, color: 'var(--attention)', marginTop: 6, lineHeight: 1.36 }}>
          {t('search.insp.siblingsNote')}
        </div>
      </section>
    ) : (
      <div className="fte-preview-note fte-insp-measure" data-testid="fte-preview-notice">
        <Icon name="info" size={13} />
        <span>{t('search.insp.previewNotice')}</span>
      </div>
    )
  ) : null;

  const evidenceBody = evidence ? (
    <>
      <div className="fte-insp-head fte-insp-measure">
        <div className="fte-insp-eyebrow">
          <span>{evidence.launchContext.name}</span>
          <span aria-hidden="true">·</span>
          <span className="mono">{fmtShortDateTime(evidence.item.startTime, dateFmt)}</span>
        </div>
        <h2
          ref={titleRef}
          className="fte-insp-title"
          data-testid="fte-inspector-title"
          tabIndex={-1}
        >
          {evidence.item.displayName || evidence.item.name}
        </h2>
        {hasDistinctRawName(evidence.item.displayName, evidence.item.name) && (
          <div className="fte-insp-rawname">{evidence.item.name}</div>
        )}
        <div className="fte-insp-idline" data-testid="fte-inspector-identity">
          <code>{project}</code>
          <span aria-hidden="true">·</span>
          <code>launch={evidence.launchId}</code>
          <span aria-hidden="true">·</span>
          <code>item={evidence.item.itemId}</code>
          {evidence.item.testCaseId && (
            <>
              <span aria-hidden="true">·</span>
              <code>{evidence.item.testCaseId}</code>
            </>
          )}
        </div>
      </div>

      {isTwoColExpand ? (
        <div className="fte-insp-grid-2">
          <div className="fte-insp-stack">
            {logSection}
            {retriesSection}
          </div>
          <div className="fte-insp-stack">
            {exclSection}
            {statusRibbon}
            {tagsSection}
            {suiteSection}
            {siblingsSection}
          </div>
        </div>
      ) : (
        <div className="fte-insp-stack">
          {exclSection}
          {statusRibbon}
          {logSection}
          {retriesSection}
          {compactTwoColMeta && suiteSection ? (
            <div className="fte-compact-meta-pair fte-insp-measure" data-compact-twocol="true">
              {tagsSection}
              {suiteSection}
            </div>
          ) : (
            <>
              {tagsSection}
              {suiteSection}
            </>
          )}
          {siblingsSection}
        </div>
      )}
    </>
  ) : null;

  const paneContent = (
    <aside
      ref={paneRef}
      className="fte-inspector"
      data-testid="fte-inspector"
      aria-label={t('search.insp.aria', { launchId: evidence?.launchId ?? 0 })}
    >
      {/* Sticky Top Bar */}
      <div className="fte-insp-bar">
        <div className="fte-insp-bar-l">
          <button
            type="button"
            className="fte-btn-xs"
            data-testid="fte-back-to-results"
            onClick={onBack}
          >
            <Icon name="back" size={12} />
            <span>{t('search.insp.back')}</span>
          </button>
          {isExpand && isDirty && (
            <span className="fte-dirty-pill" data-testid="fte-expand-dirty-badge">
              <span className="fte-dirty-dot" aria-hidden="true" />
              {t('search.dirty.unappliedKept')}
            </span>
          )}
        </div>

        <div className="fte-insp-bar-r">
          {detail && (
            <span className="fte-insp-pos" data-testid="fte-inspector-pos">
              {t('search.insp.position', { page: fmtCount(page), row: fmtCount(detail.rowNumber) })}
            </span>
          )}
          <div className="fte-stepper">
            <button
              type="button"
              data-testid="fte-inspector-prev"
              disabled={!canPrev}
              title="K / Alt+↑"
              onClick={() => onStep(-1)}
            >
              ↑ {t('search.insp.prev')}
            </button>
            <button
              type="button"
              data-testid="fte-inspector-next"
              disabled={!canNext}
              title="J / Alt+↓"
              onClick={() => onStep(1)}
            >
              ↓ {t('search.insp.next')}
            </button>
          </div>
          <div className="fte-seg" role="group" aria-label={t('search.insp.layoutAria')}>
            <button
              type="button"
              data-testid={canSplit ? 'fte-mode-split' : 'fte-mode-overlay'}
              aria-pressed={!isExpand}
              onClick={() => onSetExpand(false)}
            >
              {canSplit ? t('search.insp.modeSplit') : t('search.insp.modeOverlay')}
            </button>
            <button
              type="button"
              data-testid="fte-mode-expand"
              aria-pressed={isExpand}
              onClick={() => onSetExpand(true)}
            >
              {t('search.insp.modeExpand')}
            </button>
          </div>
        </div>
      </div>

      {loading && detail && (
        <div className="fte-insp-updating-bar" role="status" aria-live="polite">
          <span className="fte-spinner" aria-hidden="true" />
          <span>{skipping ? t('search.insp.mismatchSkipping') : t('search.insp.loading')}</span>
        </div>
      )}

      {/* Scrollable Body with UX-POLISH-01 data-evidence-density */}
      <div
        className="fte-insp-scroll"
        data-testid="fte-inspector-scroll"
        data-evidence-density={density}
      >
        {stepError && detail && (
          <div
            ref={mismatchBannerRef}
            className="fte-mismatch-banner fte-insp-measure"
            data-testid="fte-inspector-step-error"
            role="alert"
            tabIndex={-1}
          >
            <div className="fte-mismatch-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <WarnIcon />
                <span>{t('search.insp.mismatchHead')}</span>
              </span>
              {stepError.rpItemUrl && (
                <ExternalLink className="fte-btn-xs fte-btn-xs--ghost fte-btn-xs--danger" href={stepError.rpItemUrl}>
                  {t('search.row.openRp')}
                </ExternalLink>
              )}
            </div>

            <div className="fte-mismatch-rows">
              <span className="fte-mismatch-lbl is-req">{t('search.insp.mismatchRequested')}</span>
              <div className="fte-mismatch-val">
                <strong className="mono">
                  {t('search.insp.mismatchRowNum', { n: fmtCount(stepError.rowNumber) })} · #
                  {stepError.launchId} / #{stepError.itemId}
                </strong>
                {stepError.testCaseId && (
                  <>
                    {' · '}
                    <code>{stepError.testCaseId}</code>
                  </>
                )}
                <span className="fte-mismatch-reason">
                  {formatSearchItemError(stepError.code, stepError.itemId, stepError.launchId)}
                </span>
              </div>

              <span className="fte-mismatch-lbl is-cur">{t('search.insp.mismatchShowing')}</span>
              <div className="fte-mismatch-val">
                <span className="mono">
                  {t('search.insp.mismatchRowNum', { n: fmtCount(detail.rowNumber) })} · #
                  {detail.evidence.launchId} / #{detail.evidence.item.itemId}
                </span>
                <span style={{ color: 'var(--fte-ink-3)' }}>
                  {' — '}
                  {(detail.evidence.item.displayName || detail.evidence.item.name).length > 68
                    ? `${(detail.evidence.item.displayName || detail.evidence.item.name).slice(0, 68)}…`
                    : detail.evidence.item.displayName || detail.evidence.item.name}
                </span>
              </div>
            </div>

            <div className="fte-mismatch-actions">
              <button
                type="button"
                className="fte-btn-xs fte-btn-xs--primary"
                data-testid="fte-skip-next-avail"
                disabled={skipping || !hasAvailableInDirection}
                title={!hasAvailableInDirection ? t('search.insp.mismatchNoMore') : undefined}
                onClick={() => onSkipToAvailable(stepError.direction)}
              >
                {skipping
                  ? t('search.insp.mismatchSkipping')
                  : stepError.direction < 0
                    ? t('search.insp.mismatchSkipPrev')
                    : t('search.insp.mismatchSkipNext')}
              </button>
              <button
                type="button"
                className="fte-btn-xs"
                data-testid="fte-stay-current-btn"
                onClick={onDismissStepError}
              >
                {t('search.insp.mismatchStay', { row: fmtCount(detail.rowNumber) })}
              </button>
              <button
                type="button"
                className="fte-btn-xs fte-btn-xs--ghost"
                data-testid="fte-err-close-preview"
                onClick={onBack}
              >
                {t('search.insp.mismatchClose')}
              </button>
            </div>
          </div>
        )}

        {loading && !detail ? (
          <div className="fte-insp-loading fte-insp-measure" aria-busy="true">
            <div className="fte-insp-skel-line">
              <span className="fte-spinner" aria-hidden="true" />
              <span>{t('search.insp.loading')}</span>
            </div>
            <div className="pj-skel pj-skel-row" />
            <div className="pj-skel pj-skel-row" style={{ height: 110 }} />
            <div className="pj-skel pj-skel-row" />
          </div>
        ) : stepError && detail ? (
          <div className="fte-retained-frame fte-insp-measure" data-testid="fte-retained-evidence">
            <div className="fte-retained-badge" data-testid="fte-retained-badge">
              {t('search.insp.retainedBadge', {
                row: fmtCount(detail.rowNumber),
                launchId: detail.evidence.launchId,
                itemId: detail.evidence.item.itemId,
              })}
            </div>
            {evidenceBody}
          </div>
        ) : (
          evidenceBody
        )}
      </div>

      {/* Sticky 1-line ReportPortal Footer */}
      {evidence && (
        <div className="fte-insp-foot">
          <div className="fte-insp-foot-actions">
            {resolvedItemUrl && (
              <a
                className="btn btn--sm btn--primary"
                data-testid="fte-inspector-rp-link"
                href={resolvedItemUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={t('search.insp.openItemRp')}
                onClick={(e) => e.stopPropagation()}
              >
                {t('search.insp.openItemRp')}
                <Icon name="external" size={13} className="ext-icon" />
                <span className="visually-hidden"> {t('link.opensRp')}</span>
              </a>
            )}
            {resolvedLaunchUrl && (
              <ExternalLink
                className="btn btn--sm"
                href={resolvedLaunchUrl}
                title={t('search.insp.openLaunchRp', { id: evidence.launchId })}
              >
                {t('search.insp.openLaunchRp', { id: evidence.launchId })}
              </ExternalLink>
            )}
          </div>
          <div className="fte-insp-foot-meta">
            <span className="fte-kbd-hint">{t('search.insp.kbdHint')}</span>
            <span className="fte-dash-safe">
              <LockIcon />
              <span>{t('search.insp.dashboardSafe')}</span>
            </span>
          </div>
        </div>
      )}
    </aside>
  );

  if (layoutMode === 'overlay') {
    return (
      <div
        className="fte-overlay-scrim"
        data-testid="fte-overlay-scrim"
        onClick={(e) => {
          if (e.target === e.currentTarget) onBack();
        }}
      >
        {paneContent}
      </div>
    );
  }

  return paneContent;
}
