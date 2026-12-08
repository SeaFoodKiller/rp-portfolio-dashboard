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

export type InspectorTarget =
  | { kind: 'case'; launchId: number; itemId: number; baselineId?: number | null }
  | { kind: 'diagnostic'; launch: ProjectLaunchSummary }
  | { kind: 'gap'; gap: ReportingGapInfo };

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
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [logsCopied, setLogsCopied] = useState(false);

  useEffect(() => {
    setLogsCopied(false);
  }, [target, evidence?.item.itemId]);

  const handleCopyLogs = async () => {
    if (!evidence || evidence.logs.length === 0) return;
    const text = evidence.logs
      .map((l) => `[${l.level}] ${l.time ? `${l.time.slice(11, 19)} ` : ''}${l.message}`)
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
      }
      window.setTimeout(() => titleRef.current?.focus({ preventScroll: true }), 10);
    } else if (dlg.open) {
      dlg.close();
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      if (prev && prev !== document.body && document.contains(prev)) {
        prev.focus({ preventScroll: true });
      } else {
        document.getElementById('pj-main')?.focus({ preventScroll: true });
      }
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
            <div style={{ minWidth: 0 }}>
              <span className="pj-eyebrow">
                {t('pj.insp.caseEyebrow', { id: target.launchId })}
              </span>
              <h2 id="pj-drawer-title" ref={titleRef} tabIndex={-1}>
                {evidence ? evidence.item.displayName : t('pj.insp.loadingTitle')}
                {evidence?.item.paramsLabel && (
                  <span className="mono pj-muted"> [{evidence.item.paramsLabel}]</span>
                )}
              </h2>
              {evidence && (
                <>
                  {hasDistinctRawName(evidence.item.displayName, evidence.item.name) && (
                    <p className="pj-case-title">{evidence.item.name}</p>
                  )}
                  <div className="pj-insp-meta-row" data-testid="inspector-meta-row">
                    <span className="pj-insp-meta-item">
                      <em>testCaseId</em>
                      {evidence.item.testCaseId ? (
                        <span className="mono">{evidence.item.testCaseId}</span>
                      ) : (
                        <span className="pj-warn">{t('pj.id.missingFull')}</span>
                      )}
                    </span>
                    {evidence.item.codeRef && (
                      <span className="pj-insp-meta-item">
                        <em>codeRef</em>
                        <span className="mono">{evidence.item.codeRef}</span>
                      </span>
                    )}
                    {evidence.item.testCaseHash !== null && (
                      <span className="pj-insp-meta-item">
                        <em>hash</em>
                        <span className="mono">{evidence.item.testCaseHash}</span>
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

          <div className="pj-drawer-body">
            {loading && !evidence ? (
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
            ) : evidence ? (
              <>
                {/* Status & Native Defect Summary */}
                <div className={`pj-drawer-box ${evidence.item.isAmbiguousInLaunch || !evidence.item.testCaseId ? 'warn' : 'wash'}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 5 }}>
                    <span className={`pj-pill ${evidence.item.status.toLowerCase()}`}>
                      {formatLeafStatus(evidence.item.status, t)}
                    </span>
                    {evidence.item.defect && (
                      <span className={`pj-def-tag ${evidence.item.defect.typeRef}`}>
                        {evidence.item.defect.shortName} · {evidence.item.defect.longName}
                      </span>
                    )}
                    {evidence.item.retryRecovered && (
                      <span className="pj-pill unknown_history">
                        {t('pj.st.retryRecoveredBadge', { att: evidence.item.attemptCount })}
                      </span>
                    )}
                    {evidence.item.retryExhausted && (
                      <span className="pj-pill failed">
                        {t('pj.st.retryExhaustedBadge', { att: evidence.item.attemptCount })}
                      </span>
                    )}
                  </div>
                  <div className="pj-kv-grid three num" style={{ marginTop: 6 }}>
                    <div className="pj-kv">
                      <span>{t('pj.st.colFinal')}</span>
                      <strong className="mono">{fmtDurationMs(evidence.item.finalDurationMs)}</strong>
                    </div>
                    <div className="pj-kv">
                      <span>{t('pj.st.colCumulative')}</span>
                      <strong className="mono">{fmtDurationMs(evidence.item.cumulativeDurationMs)}</strong>
                    </div>
                    <div className="pj-kv">
                      <span>{t('pj.insp.retryOverhead')}</span>
                      <strong className="mono">{fmtDurationMs(evidence.item.retryOverheadMs)}</strong>
                    </div>
                  </div>
                </div>

                {/* Item-Level Native Attributes & Bare Tags */}
                <div className="pj-attr-list" aria-label={t('pj.insp.attrsAria')}>
                  {Object.entries(evidence.item.attributes).length > 0 || (evidence.item.tags && evidence.item.tags.length > 0) ? (
                    <>
                      {Object.entries(evidence.item.attributes).flatMap(([k, vals]) =>
                        vals.map((v) => (
                          <span key={`${k}:${v}`} className="pj-attr-chip">
                            <em>{k}:</em>
                            {v}
                          </span>
                        )),
                      )}
                      {(evidence.item.tags ?? []).map((tag) => (
                        <span key={`tag:${tag}`} className="pj-attr-chip">
                          {tag}
                        </span>
                      ))}
                    </>
                  ) : (
                    <span className="pj-attr-chip missing">{t('pj.meta.noItemAttrs')}</span>
                  )}
                  {evidence.item.suitePath && (
                    <span className="pj-attr-chip">
                      <em>{t('pj.dim.suite')}:</em>
                      {evidence.item.suitePath}
                    </span>
                  )}
                </div>

                {/* Ambiguous Launch Siblings (DI-04, FR-03 — ALL records preserved!) */}
                {evidence.ambiguousLaunchRecords.length > 1 && (
                  <div className="pj-drawer-box warn">
                    <span className="pj-eyebrow" style={{ color: 'var(--attention)', display: 'block', marginBottom: 6 }}>
                      {t('pj.insp.ambigLaunchTitle', { n: evidence.ambiguousLaunchRecords.length })}
                    </span>
                    {evidence.ambiguousLaunchRecords.map((rec) => (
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
                            evidence.launchId,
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

                {/* Retry Attempt Breakdown (PD-DI-26, PD-DI-27) */}
                {evidence.item.retries.length > 0 && (
                  <div className="pj-drawer-box">
                    <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 6 }}>
                      {t('pj.insp.retriesTitle', { n: evidence.item.attemptCount })}
                    </span>
                    {evidence.item.retries.map((r, idx) => (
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
                        {t('pj.insp.attemptFinal', { n: evidence.item.attemptCount })} ·{' '}
                        {formatLeafStatus(evidence.item.status, t)}
                      </span>
                      <span className="mono">{fmtDurationMs(evidence.item.finalDurationMs)}</span>
                    </div>
                  </div>
                )}

                {/* Baseline vs Candidate Evidence */}
                {evidence.baselineLaunchId && evidence.baselineLaunchId !== evidence.launchId && (
                  <div className="pj-drawer-box">
                    <span className="pj-eyebrow muted" style={{ display: 'block', marginBottom: 7 }}>
                      {t('pj.insp.baseVsCand')}
                    </span>
                    <div className="pj-kv-grid">
                      <div className="pj-kv">
                        <span>
                          {t('pj.tl.baseline')} #{evidence.baselineLaunchId}
                        </span>
                        {evidence.baselineRecords.length > 1 ? (
                          <strong className="pj-warn">
                            {t('pj.cp.badgeAmbig', { n: evidence.baselineRecords.length })}
                          </strong>
                        ) : evidence.baselineRecords[0] ? (
                          <>
                            <strong>
                              {formatLeafStatus(evidence.baselineRecords[0].status, t)} ·{' '}
                              {fmtDurationMs(evidence.baselineRecords[0].finalDurationMs)}
                            </strong>
                            <ExternalLink
                              className="pj-rp-mini"
                              href={testItemUrl(
                                overview.rpBaseUrl,
                                overview.rpVersion,
                                overview.project,
                                evidence.baselineLaunchId,
                                evidence.baselineRecords[0].itemId,
                                evidence.baselineRecords[0].pathItemIds,
                              )}
                            >
                              {t('pj.insp.openBaseItem')}
                            </ExternalLink>
                          </>
                        ) : (
                          <strong className="pj-muted">
                            {evidence.item.testCaseId ? t('pj.cp.absent') : t('pj.cp.badgeMissingId')}
                          </strong>
                        )}
                      </div>

                      <div className="pj-kv">
                        <span>
                          {t('pj.cp.candidate')} #{evidence.launchId}
                        </span>
                        <strong>
                          {formatLeafStatus(evidence.item.status, t)} · {fmtDurationMs(evidence.item.finalDurationMs)}
                        </strong>
                        <ExternalLink
                          className="pj-rp-mini"
                          href={testItemUrl(
                            overview.rpBaseUrl,
                            overview.rpVersion,
                            overview.project,
                            evidence.launchId,
                            evidence.item.itemId,
                            evidence.item.pathItemIds,
                          )}
                        >
                          {t('pj.insp.openCandItem')}
                        </ExternalLink>
                      </div>
                    </div>
                  </div>
                )}

                {/* Post-filtered Cohort History Grid (FR-03 + PL-08 / CP-04 explicit compare affordance) */}
                {evidence.history.length > 0 && (
                  <div data-testid="inspector-cohort-history">
                    <div className="pj-insp-section-head">
                      <span className="pj-eyebrow muted">{t('pj.insp.historyTitle')}</span>
                      <span className="pj-grp-meta">
                        {t('pj.insp.historyChecked', { n: evidence.historyMeta.cohortRunsChecked })}
                        {evidence.historyMeta.hashCollisionFilteredCount > 0 &&
                          ` · ${t('pj.insp.hashCollFiltered', { n: evidence.historyMeta.hashCollisionFilteredCount })}`}
                      </span>
                    </div>
                    <p className="pj-insp-cue" data-testid="inspector-cohort-cue">
                      {t('pj.insp.cohortCompareCue', { id: evidence.launchId })}
                    </p>
                    <div className="pj-drawer-hist-grid">
                      {evidence.history.map((h) => {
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
                        const isCur = h.launchId === evidence.launchId;
                        const statusDisp = formatLeafStatus(h.status, t);
                        const tileAria = isCur
                          ? t('pj.insp.currentTileAria', { runId: h.launchId, status: statusDisp })
                          : t('pj.insp.compareTileAria', {
                              runId: h.launchId,
                              status: statusDisp,
                              curId: evidence.launchId,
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
                                  Math.min(h.launchId, evidence.launchId),
                                  Math.max(h.launchId, evidence.launchId),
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

                {/* On-Demand Execution Log Excerpt (PL-09: stacked header + Copy snippet + syntax tinting) */}
                <div>
                  <div className="pj-insp-log-head">
                    <div className="pj-insp-section-head">
                      <span className="pj-eyebrow muted">{t('pj.insp.logTitle')}</span>
                      {evidence.logs.length > 0 && (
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
                    {evidence.logs.length > 0 ? (
                      evidence.logs.map((l, idx) => {
                        const lvl = (l.level || 'INFO').toUpperCase();
                        const lvlCls =
                          lvl === 'ERROR' || lvl === 'FATAL'
                            ? 'err'
                            : lvl === 'WARN' || lvl === 'WARNING'
                              ? 'warn'
                              : 'info';
                        return (
                          <div key={idx} className="pj-log-line">
                            <span className={`pj-log-lvl ${lvlCls}`}>[{lvl}]</span>
                            {l.time && <span className="pj-log-ts"> {l.time.slice(11, 19)}</span>}
                            <span className="pj-log-msg"> {l.message}</span>
                          </div>
                        );
                      })
                    ) : (
                      t('pj.insp.noLogs')
                    )}
                  </div>
                </div>

                {/* Direct Native ReportPortal Evidence Actions */}
                <div className="pj-drawer-actions">
                  <ExternalLink
                    className="btn btn--primary"
                    href={testItemUrl(
                      overview.rpBaseUrl,
                      overview.rpVersion,
                      overview.project,
                      evidence.launchId,
                      evidence.item.itemId,
                      evidence.item.pathItemIds,
                    )}
                  >
                    {t('pj.insp.openItemRp')}
                  </ExternalLink>
                  <ExternalLink
                    className="btn"
                    href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, evidence.launchId)}
                  >
                    {t('pj.insp.openLaunchRp', { id: evidence.launchId })}
                  </ExternalLink>
                  {evidence.baselineLaunchId && evidence.baselineLaunchId !== evidence.launchId && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        onClose();
                        onComparePair(evidence.baselineLaunchId!, evidence.launchId);
                      }}
                    >
                      {t('pj.feed.fullDiff')}
                    </button>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </>
      )}
    </dialog>
  );
}
