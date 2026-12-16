import { Fragment, useState, type ReactNode } from 'react';
import type { PortfolioSnapshot, StreamSnapshot } from '../domain/types';
import {
  EXCLUSIONS,
  EXECUTION_FILTERS,
  coverageExplain,
  coverageLabel,
  coverageOf,
  coverageShort,
  displayState,
  signalsOf,
  stateLabel,
  triageCompare,
  type CoverageBucket,
  type PortfolioSummary,
  type SignalFilter,
} from '../domain/portfolio';
import {
  gapCodes,
  projectStatusDescription,
  projectStatusLabel,
  shortAction,
  type ProjectCounts,
  type ProjectStatus,
  type ProjectSummary,
  type Signal,
  type SignalCounts,
} from '../domain/projects';
import { nested } from '../domain/messages';
import { formatInt, formatRate, formatSignedPp } from '../domain/format';
import { projectHref, streamHref, type Filters } from '../state/route';
import {
  capturePortfolioReturnState,
  shouldCaptureNavigationClick,
  uninvestigatedFailuresTarget,
} from '../state/portfolioReturn';
import { t } from '../i18n/t';
import { evidenceFor } from './triage';
import { computeChangeAxisMaxPp, StreamTableRow } from './overview';
import { ExternalLink, Icon, RunningDot, StateGlyph } from './primitives';

const sep = () => t('list.sep');
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function StatusBadge({ status, severity }: { status: ProjectStatus; severity?: string | null }) {
  return (
    <span className={`pstatus pstatus--${status}${severity ? ` pstatus--${severity.toLowerCase()}` : ''}`} title={t(projectStatusDescription(status))}>
      <i aria-hidden="true" />
      {t(projectStatusLabel(status))}
    </span>
  );
}

/** The signal an issue belongs to. Test quality, execution and reporting are never merged into one label. */
export function SignalTag({ signal }: { signal: Signal }) {
  return (
    <span className={`kind kind--${signal}`} title={t(`signal.${signal}.desc`)}>
      {t(`signal.${signal}.title`)}
    </span>
  );
}

// ------------------------------------------------------------------ executive summary (Direction D: evidence-first)

/** A summary target that filters the portfolio list (URL state). */
export type CrossFilter =
  | { kind: 'pstatus'; values: ProjectStatus[] }
  | { kind: 'sig'; values: SignalFilter[] }
  | { kind: 'coverage'; values: CoverageBucket[] };

export function isCrossFilterActive(f: Filters, c: CrossFilter): boolean {
  if (c.kind === 'pstatus') return f.view === 'projects' && sameSet(f.pstatus, c.values);
  if (c.kind === 'sig') return f.view === 'streams' && sameSet(f.sig, c.values);
  return f.view === 'streams' && sameSet(f.coverage, c.values);
}

export function ExecutiveSummary({
  summary,
  counts,
  signals,
  projects,
  filters,
  onFilter,
}: {
  summary: PortfolioSummary;
  counts: ProjectCounts;
  signals: SignalCounts;
  projects: ProjectSummary[];
  filters: Filters;
  onFilter: (c: CrossFilter) => void;
}) {
  const c = summary.coverage;
  const agg = summary.aggregate;
  const notCounted = c.total - c.counted;
  const gaps = EXCLUSIONS.filter((b) => c.buckets[b].length > 0);
  const executionProblems = signals.interrupted + signals.setupFailures + signals.noCases;
  const unavailableCount = c.buckets.unavailable.length;
  const hasUnavailable = unavailableCount > 0;
  // DI-04: coverage.onTime === ok && latest && !stale; coverage.buckets.overdue.length === ok && latest && stale.
  const currentWithLatestRun = c.onTime;
  const staleWithLatestRun = c.buckets.overdue.length;
  const overdueOnlyExec = signals.withLatestRun > 0 && currentWithLatestRun === 0 && staleWithLatestRun > 0;

  // Coverage bar segments: individual stream blocks up to 24 streams; proportional segments beyond.
  const barBuckets: CoverageBucket[] = ['counted', ...gaps];
  const segments: { key: string; bucket: CoverageBucket; flex: number; title: string }[] =
    c.total <= 24
      ? barBuckets.flatMap((b) =>
          c.buckets[b].map((s) => ({
            key: s.key,
            bucket: b,
            flex: 1,
            title: `${s.config.project} · ${s.config.name} ${s.config.environment}: ${t(coverageLabel(b))}`,
          })),
        )
      : barBuckets
          .filter((b) => c.buckets[b].length > 0)
          .map((b) => ({
            key: b,
            bucket: b,
            flex: c.buckets[b].length,
            title: `${c.buckets[b].length} ${t(coverageLabel(b))}`,
          }));

  // Execution reliability detail parts (DI-01, DI-02, DI-04, DI-05)
  const execParts = [
    signals.interrupted > 0 ? t('exec.execution.short.interrupted', { n: signals.interrupted }) : null,
    signals.setupFailures > 0 ? t('exec.execution.short.setup-failure', { n: signals.setupFailures }) : null,
    signals.noCases > 0 ? t('exec.execution.short.no-cases', { n: signals.noCases }) : null,
    signals.running > 0 ? t('exec.execution.runningAtSnapshot', { n: signals.running }) : null,
    hasUnavailable ? t('exec.execution.unknownPartial', { n: unavailableCount }) : null,
  ].filter(Boolean) as string[];
  const overdueAuxParts = [
    signals.running > 0 ? t('exec.execution.runningAtSnapshot', { n: signals.running }) : null,
    hasUnavailable ? t('exec.execution.unknownPartial', { n: unavailableCount }) : null,
  ].filter(Boolean) as string[];

  const failedTarget: CrossFilter = { kind: 'sig', values: ['failed-cases'] };
  const execTarget: CrossFilter = { kind: 'sig', values: [...EXECUTION_FILTERS] };
  const attentionTarget: CrossFilter = { kind: 'pstatus', values: ['attention'] };
  const gapsTarget: CrossFilter = { kind: 'pstatus', values: ['gaps'] };

  return (
    <section className="evidence" aria-label={t('exec.aria')}>
      <div className="coverage">
        <div className="coverage-main">
          <h2 className="label">{t('signal.reporting.title')}</h2>
          <div className="coverage-value">
            <strong className="num">
              {c.counted} <small>{t('exec.ofTotal', { total: c.total })}</small>
            </strong>
            <div>
              <b>{t('exec.reporting.countedTitle')}</b>
              <span className="num">{t('exec.reporting.casesInRate', { n: agg.total })}</span>
            </div>
          </div>
          {segments.length > 0 && (
            <div className="coverage-bar" aria-hidden="true">
              {segments.map((seg) => (
                <span key={seg.key} className={`cov-seg cov-seg--${seg.bucket}`} style={{ flex: seg.flex }} title={seg.title} />
              ))}
            </div>
          )}
        </div>
        <div className="coverage-gaps">
          <h3>
            {notCounted > 0
              ? t('exec.reporting.excludedHeading', { n: notCounted })
              : c.total > 0
                ? t('exec.reporting.allCounted')
                : t('exec.reporting.noStreams')}
          </h3>
          {gaps.length > 0 && (
            <ul className="gap-list" aria-label={t('exec.reporting.dropsAria')}>
              {gaps.map((b) => {
                const target: CrossFilter = { kind: 'coverage', values: [b] };
                const active = isCrossFilterActive(filters, target);
                const streamCountText = t('count.streams', { n: c.buckets[b].length });
                return (
                  <li key={b}>
                    <button
                      type="button"
                      className={`gap-btn${active ? ' is-on' : ''}`}
                      aria-pressed={active}
                      aria-label={t('exec.reporting.showBucketAria', { streams: streamCountText, bucket: t(coverageLabel(b)) })}
                      title={t(coverageExplain(b))}
                      onClick={() => onFilter(target)}
                    >
                      <i className={`mark cov-seg--${b}`} aria-hidden="true" />
                      <b className="num">{c.buckets[b].length}</b>
                      <span>{t(coverageLabel(b))}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <details className="disclosure">
            <summary>
              {notCounted > 0 ? t('exec.reporting.whyExcluded') : t('exec.reporting.howCounted')}
              <Icon name="chevron" size={13} className="disclosure__icon" />
            </summary>
            <p>{t('exec.reporting.ruleExplain')}</p>
          </details>
        </div>
      </div>

      <div className="metrics">
        {/* Column 1: Test quality */}
        <article className="metric">
          <h3 className="label">{t('signal.quality.title')}</h3>
          <div className="metric-lead">
            <strong className="num">{formatRate(agg.rate)}</strong>
            <span>{t('exec.quality.rate')}</span>
          </div>
          <p className="metric-detail">
            {c.total === 0 ? (
              t('exec.noStreamsInScope')
            ) : c.counted === 0 ? (
              t('exec.quality.noCounted')
            ) : agg.likeForLikePp === null ? (
              t('exec.quality.noLikeForLike')
            ) : (
              <>
                <b className={`num${agg.likeForLikePp < -0.05 ? ' negative' : agg.likeForLikePp > 0.05 ? ' positive' : ''}`}>
                  {formatSignedPp(agg.likeForLikePp, 1)}
                </b>{' '}
                {t('exec.quality.likeForLikeAcross', { n: agg.pairedStreams })}
              </>
            )}
          </p>
          {signals.failedCases > 0 && (
            <button
              type="button"
              className={`text-button metric-action${isCrossFilterActive(filters, failedTarget) ? ' is-on' : ''}`}
              aria-pressed={isCrossFilterActive(filters, failedTarget)}
              onClick={() => onFilter(failedTarget)}
            >
              {t('exec.quality.showFailed', { n: signals.failedCases })}
            </button>
          )}
        </article>

        {/* Column 2: Execution reliability — strict DI-01, DI-02, DI-04, DI-05 */}
        <article className="metric">
          <h3 className="label">{t('signal.execution.title')}</h3>
          {c.total === 0 ? (
            <>
              <div className="metric-lead">
                <strong className="num muted">—</strong>
                <span>{t('exec.noStreamsInScope')}</span>
              </div>
              <p className="metric-detail">{t('exec.execution.emptyDetail')}</p>
            </>
          ) : signals.withLatestRun === 0 ? (
            <>
              <div className="metric-lead">
                <strong className="num muted">—</strong>
                <span>{hasUnavailable ? t('exec.execution.unknownUnavailable') : t('exec.execution.noCompletedRuns')}</span>
              </div>
              <p className="metric-detail">
                {hasUnavailable ? t('exec.execution.unavailableNote') : t('exec.execution.noCompletedNote')}
                {signals.running > 0 ? ` · ${t('exec.execution.runningAtSnapshot', { n: signals.running })}` : ''}
              </p>
            </>
          ) : overdueOnlyExec ? (
            <>
              <div className="metric-lead">
                <strong className="num muted">—</strong>
                <span>{t('comparison.execNotCurrent')}</span>
              </div>
              <p className="metric-detail">
                {executionProblems === 0
                  ? [t('comparison.execOverdueLastKnown'), ...overdueAuxParts].join(' · ')
                  : [t('exec.execution.overdueProblems', { x: executionProblems, y: staleWithLatestRun }), ...execParts].join(' · ')}
              </p>
              {executionProblems > 0 && (
                <button
                  type="button"
                  className={`text-button metric-action${isCrossFilterActive(filters, execTarget) ? ' is-on' : ''}`}
                  aria-pressed={isCrossFilterActive(filters, execTarget)}
                  onClick={() => onFilter(execTarget)}
                >
                  {t('exec.execution.showProblems')}
                </button>
              )}
            </>
          ) : (
            <>
              <div className="metric-lead">
                <strong className="num">{t('exec.xOfY', { x: executionProblems, y: signals.withLatestRun })}</strong>
                <span>{t('exec.execution.latestProblems')}</span>
              </div>
              <p className="metric-detail">
                {execParts.length > 0 ? execParts.join(' · ') : t('exec.execution.noneReported')}
              </p>
              {executionProblems > 0 && (
                <button
                  type="button"
                  className={`text-button metric-action${isCrossFilterActive(filters, execTarget) ? ' is-on' : ''}`}
                  aria-pressed={isCrossFilterActive(filters, execTarget)}
                  onClick={() => onFilter(execTarget)}
                >
                  {t('exec.execution.showProblems')}
                </button>
              )}
            </>
          )}
        </article>

        {/* Column 3: Project health — strict DI-02 */}
        <article className="metric">
          <h3 className="label">{t('exec.health.label')}</h3>
          {projects.length === 0 ? (
            <>
              <div className="metric-lead">
                <strong className="num muted">—</strong>
                <span>{t('exec.health.noProjectsInScope')}</span>
              </div>
              <p className="metric-detail">{t('exec.health.emptyDetail')}</p>
            </>
          ) : (
            <>
              <div className="metric-lead">
                <strong className="num">{t('exec.xOfY', { x: counts.byStatus.attention, y: projects.length })}</strong>
                <span>{t('exec.health.needAction')}</span>
              </div>
              <p className="metric-detail">
                {t('exec.health.gapsAndOntrack', { gaps: counts.byStatus.gaps, ontrack: counts.byStatus.ontrack })}
              </p>
              {counts.byStatus.attention > 0 ? (
                <button
                  type="button"
                  className={`text-button metric-action${isCrossFilterActive(filters, attentionTarget) ? ' is-on' : ''}`}
                  aria-pressed={isCrossFilterActive(filters, attentionTarget)}
                  onClick={() => onFilter(attentionTarget)}
                >
                  {t('exec.health.showInTable', { n: counts.byStatus.attention })}
                </button>
              ) : counts.byStatus.gaps > 0 ? (
                <button
                  type="button"
                  className={`text-button metric-action${isCrossFilterActive(filters, gapsTarget) ? ' is-on' : ''}`}
                  aria-pressed={isCrossFilterActive(filters, gapsTarget)}
                  onClick={() => onFilter(gapsTarget)}
                >
                  {t('exec.health.showGapsInTable', { n: counts.byStatus.gaps })}
                </button>
              ) : null}
            </>
          )}
        </article>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ management attention (Refined First Follow-up)

function evidenceLinkLabel(ev: ReturnType<typeof evidenceFor>): string {
  if (ev.runId === null) return t(ev.buttonLabel);
  if (ev.historical || ev.partial) return t(ev.buttonLabel);
  return t('link.openRunShort', { id: ev.runId });
}

/** Keeps each ` · `-delimited metric segment (e.g. `−20.0 pp`) indivisible so unit tokens never orphan on wrap. */
function ImpactSegments({ text }: { text: string }) {
  const parts = text.split(' · ');
  return (
    <>
      {parts.map((part, idx) => (
        <Fragment key={idx}>
          {idx > 0 && ' · '}
          <span className="impact-seg">{part}</span>
        </Fragment>
      ))}
    </>
  );
}

function NextRow({
  p,
  rank,
  snapshot,
  selected,
  inTable,
  onOpen,
}: {
  p: ProjectSummary;
  rank: number;
  snapshot: PortfolioSnapshot;
  selected: boolean;
  inTable: boolean;
  onOpen: (project: string) => void;
}) {
  const s = p.primary?.stream ?? p.lead;
  const st = displayState(s);
  const ev = evidenceFor(s, snapshot);
  const tiTarget = uninvestigatedFailuresTarget(s);
  const tiControlId = `portfolio-ti-next-${p.key}`;
  const impactText = p.primary ? t(p.primary.impact) || t(p.primary.title) : '';

  return (
    <article className={`next-row${selected ? ' is-selected' : ''}`}>
      <span className="next-rank num" aria-label={t('mgmt.priorityRankAria', { rank })}>
        {rank}
      </span>
      <div className="next-body">
        <div className="next-title-row">
          <StateGlyph state={st} size={10} />
          <h4 className="next-title">{p.project}</h4>
          <span className="next-team">{t('team.name', { team: p.team })}</span>
        </div>
        <div className="next-action">{p.action ? t(shortAction(p.action)) : t('action.none')}</div>
        <p className="next-impact">
          <span>
            {s.config.name} <span className="env">{s.config.environment}</span>
          </span>
          {impactText && (
            <span className="num">
              {' · '}
              <ImpactSegments text={impactText} />
            </span>
          )}
          {!inTable && <span className="outside-tag"> · {t('mgmt.outsideTable')}</span>}
        </p>
      </div>
      <div className="next-links">
        {tiTarget && (
          <a
            id={tiControlId}
            className="ti-action-link"
            href={tiTarget.href}
            data-testid={`investigate-ti-next-${p.key}`}
            onClick={(e) => {
              if (!shouldCaptureNavigationClick(e)) return;
              capturePortfolioReturnState(tiTarget.project, tiControlId, undefined, {
                targetStreamId: tiTarget.streamId,
                targetHref: tiTarget.href,
              });
            }}
          >
            {t('pf.action.investigateTiShort', { n: tiTarget.count })}
          </a>
        )}
        <button
          type="button"
          id={`mrow-${p.key}`}
          className="text-button next-details-btn"
          aria-haspopup="dialog"
          aria-expanded={selected}
          onClick={() => onOpen(p.project)}
        >
          {t('mgmt.projectDetails')}
        </button>
        {ev.runId !== null && (
          <ExternalLink className="run-link" href={ev.href} title={t(ev.caption)}>
            {t(ev.linkLabel)}
          </ExternalLink>
        )}
      </div>
    </article>
  );
}

export function ManagementAttention({
  projects,
  totalInPortfolio,
  snapshot,
  inTable,
  selected,
  onOpen,
  onClearScope,
}: {
  projects: ProjectSummary[];
  totalInPortfolio: number;
  snapshot: PortfolioSnapshot;
  inTable: Set<string>;
  selected: string;
  onOpen: (project: string) => void;
  onClearScope: () => void;
}) {
  const [showAllNext, setShowAllNext] = useState(false);
  const [showAllGaps, setShowAllGaps] = useState(false);

  const action = projects.filter((p) => p.status === 'attention');
  const followUp = projects.filter((p) => p.status === 'gaps');
  const onTrack = projects.filter((p) => p.status === 'ontrack');
  const lead = action[0] ?? followUp[0] ?? null;
  const remainder = lead ? (lead.status === 'attention' ? action.slice(1) : followUp.slice(1)) : [];
  const leadStream = lead ? lead.primary?.stream ?? lead.lead : null;
  const leadSeverity = leadStream ? displayState(leadStream) : null;
  const leadSignal: Signal = lead?.primary?.signal ?? 'reporting';
  const remainingIssues = lead ? lead.issues.filter((i) => i !== lead.primary) : [];
  const leadEv = leadStream ? evidenceFor(leadStream, snapshot) : null;
  const leadTiTarget = leadStream ? uninvestigatedFailuresTarget(leadStream) : null;
  const leadTiControlId = lead ? `portfolio-ti-lead-${lead.key}` : '';

  let subtitle: string;
  if (projects.length === 0) {
    subtitle = t('mgmt.scopeEmptySub');
  } else if (action.length === 0 && followUp.length === 0) {
    subtitle = t('mgmt.countOnTrack', { total: projects.length });
  } else if (followUp.length > 0) {
    subtitle = t('mgmt.countActionAndFollowUp', { action: action.length, followUp: followUp.length });
  } else {
    subtitle = t('mgmt.countActionOnly', { action: action.length });
  }

  return (
    <section className="attention" aria-labelledby="attention-title">
      <div className="section-heading">
        <div>
          <h2 id="attention-title">{t('mgmt.title')}</h2>
          <p>{subtitle}</p>
        </div>
        {lead && (
          <details className="disclosure rank-rule">
            <summary>
              {t('mgmt.whyOrder')}
              <Icon name="chevron" size={13} className="disclosure__icon" />
            </summary>
            <p>{t('mgmt.whyOrderBody')}</p>
          </details>
        )}
      </div>

      {lead && leadStream && leadSeverity && leadEv ? (
        <>
          <div className={`attention-grid${remainder.length === 0 ? ' solo' : ''}`}>
            {/* Refined First Follow-up: 5 scannable layers, never one long generated sentence as dominant headline */}
            <article className={`lead lead--${leadSeverity.toLowerCase()}${selected === lead.project ? ' is-selected' : ''}`}>
              <div className="lead-header">
                <span className="label">
                  {lead.status === 'attention' ? t('mgmt.firstFollowUp') : t('mgmt.firstReporting')}
                </span>
                <span className={`severity-pill severity-pill--${leadSeverity.toLowerCase()}`}>
                  <StateGlyph state={leadSeverity} size={10} />
                  {t(stateLabel(leadSeverity))}
                </span>
                <SignalTag signal={leadSignal} />
              </div>

              <div className="lead-identity">
                <h3>{lead.project}</h3>
                <span className="lead-team">{t('team.name', { team: lead.team })}</span>
              </div>

              <div className="lead-rec">
                <p className="lead-action">{lead.action ? t(shortAction(lead.action)) : t('action.none')}</p>
              </div>

              <div className="lead-impact">
                <span className="lead-stream">
                  {leadStream.config.name} <span className="env">{leadStream.config.environment}</span>
                </span>
                {lead.primary && (
                  <>
                    <span className="lead-sep" aria-hidden="true">·</span>
                    <b className={`lead-impact-val num lead-impact-val--${leadSeverity.toLowerCase()}`}>
                      <ImpactSegments text={t(lead.primary.impact)} />
                    </b>
                  </>
                )}
                {!inTable.has(lead.project) && (
                  <span className="outside-tag">{t('mgmt.outsideTable')}</span>
                )}
              </div>

              <div className="lead-links">
                {leadTiTarget && (
                  <a
                    id={leadTiControlId}
                    className="btn btn--primary btn--sm"
                    href={leadTiTarget.href}
                    data-testid="investigate-ti-lead"
                    onClick={(e) => {
                      if (!shouldCaptureNavigationClick(e)) return;
                      capturePortfolioReturnState(leadTiTarget.project, leadTiControlId, undefined, {
                        targetStreamId: leadTiTarget.streamId,
                        targetHref: leadTiTarget.href,
                      });
                    }}
                  >
                    {t('pf.action.investigateTi', { n: leadTiTarget.count })}
                  </a>
                )}
                <button
                  type="button"
                  id={`mrow-${lead.key}`}
                  className={leadTiTarget ? 'btn btn--sm' : 'btn btn--primary btn--sm'}
                  aria-haspopup="dialog"
                  aria-expanded={selected === lead.project}
                  onClick={() => onOpen(lead.project)}
                >
                  {t('mgmt.projectDetails')}
                </button>
                <ExternalLink className="run-link" href={leadEv.href} title={t(leadEv.caption)}>
                  {evidenceLinkLabel(leadEv)}
                </ExternalLink>
                {remainingIssues.length > 0 && (
                  <button
                    type="button"
                    className="text-button secondary"
                    onClick={() => onOpen(lead.project)}
                  >
                    {t('mgmt.otherIssues', { n: remainingIssues.length })}
                  </button>
                )}
              </div>
            </article>

            {remainder.length > 0 && (
              <div className="next">
                <h3 className="label">{t('mgmt.nextInPriority')}</h3>
                {(showAllNext ? remainder : remainder.slice(0, 2)).map((p, i) => (
                  <NextRow
                    key={p.key}
                    p={p}
                    rank={i + 2}
                    snapshot={snapshot}
                    selected={selected === p.project}
                    inTable={inTable.has(p.project)}
                    onOpen={onOpen}
                  />
                ))}
                {remainder.length > 2 && (
                  <button
                    type="button"
                    className="text-button next-more"
                    onClick={() => setShowAllNext((v) => !v)}
                  >
                    {showAllNext
                      ? t('mgmt.showFewerProjects')
                      : t('mgmt.showMoreProjects', { n: remainder.length - 2 })}
                  </button>
                )}
                {remainder.length < 2 && onTrack.length > 0 && (
                  <div className="next-ontrack-foot" data-testid="next-ontrack-summary">
                    <span>
                      <b>{t('mgmt.otherOnTrack', { n: onTrack.length })}</b>
                      {' · '}
                      {onTrack.slice(0, 3).map((p) => p.project).join(', ')}
                      {onTrack.length > 3 ? ` +${onTrack.length - 3}` : ''}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {action.length > 0 && followUp.length > 0 && (
            <div className="next queue-followup">
              <div className="queue-followup__head">
                <h3>{t('pstatus.gaps.label')}</h3>
                <span className="table-meta">{t('mgmt.group.gaps')}</span>
              </div>
              {(showAllGaps ? followUp : followUp.slice(0, 3)).map((p, i) => (
                <NextRow
                  key={p.key}
                  p={p}
                  rank={action.length + i + 1}
                  snapshot={snapshot}
                  selected={selected === p.project}
                  inTable={inTable.has(p.project)}
                  onOpen={onOpen}
                />
              ))}
              {followUp.length > 3 && (
                <button
                  type="button"
                  className="text-button next-more"
                  onClick={() => setShowAllGaps((v) => !v)}
                >
                  {showAllGaps ? t('mgmt.showFewerProjects') : t('mgmt.showAllFollowUps', { n: followUp.length })}
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="no-action">
          <p>{projects.length > 0 ? t('mgmt.empty') : t('mgmt.scopeEmptyBody')}</p>
          {projects.length === 0 && totalInPortfolio > 0 && (
            <button type="button" className="btn btn--sm" onClick={onClearScope}>
              {t('scope.clear')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ project portfolio comparison table (Direction D)

function ProjectExecutionCell({ p }: { p: ProjectSummary }) {
  const unavailableCount = p.streams.filter((s) => s.availability === 'unavailable').length;
  const currentOkWithRun = p.streams.some((s) => s.availability === 'ok' && s.latest && s.freshness.state !== 'stale');
  const overdueOkWithRun = p.streams.some((s) => s.availability === 'ok' && s.latest && s.freshness.state === 'stale');

  let main: ReactNode;
  let sub: ReactNode = null;

  if (p.executionIssues > 0) {
    const codes = new Map<string, number>();
    p.bySignal.execution.forEach((i) => codes.set(i.code, (codes.get(i.code) ?? 0) + 1));
    main = (
      <div className="exec-issues-list">
        {[...codes.entries()].map(([code, n]) => {
          const severity = p.bySignal.execution.find((i) => i.code === code)!.severity;
          return (
            <span key={code} className={`exec-issue-item tone-${severity.toLowerCase()}`}>
              <StateGlyph state={severity} size={9} />
              {t(`pe.code.${code}`, { n })}
            </span>
          );
        })}
      </div>
    );
    if (unavailableCount > 0) {
      sub = <div className="table-meta">{t('comparison.execUnknownPartial', { n: unavailableCount })}</div>;
    }
  } else if (unavailableCount > 0 && !currentOkWithRun && !overdueOkWithRun) {
    // DI-01: all runs unavailable -> Unknown
    main = <span className="muted is-italic">{t('pe.unknown')}</span>;
  } else if (currentOkWithRun) {
    main = <span>{t('pe.ok')}</span>;
    if (unavailableCount > 0) {
      sub = <div className="table-meta">{t('comparison.execUnknownPartial', { n: unavailableCount })}</div>;
    }
  } else if (overdueOkWithRun) {
    // DI-04: all assessed runs are overdue
    main = <span className="muted">{t('comparison.execNotCurrent')}</span>;
    sub = <div className="table-meta">{t('comparison.execOverdueLastKnown')}</div>;
  } else {
    main = <span className="muted">{t('pe.none')}</span>;
  }

  return (
    <div>
      <div>{main}</div>
      {sub}
      {p.running > 0 && (
        <div className="table-meta table-running">
          <RunningDot label={t('running.inProgress')} />
          <span>{t('exec.execution.runningAtSnapshot', { n: p.running })}</span>
        </div>
      )}
    </div>
  );
}

export function ProjectTable({
  projects,
  snapshot,
  now,
  expanded,
  selected,
  onToggle,
  onOpen,
  onClearTable,
  onClearScope,
}: {
  projects: ProjectSummary[];
  snapshot: PortfolioSnapshot;
  now: Date;
  expanded: Set<string>;
  selected: string;
  onToggle: (project: string) => void;
  onOpen: (project: string) => void;
  onClearTable?: () => void;
  onClearScope?: () => void;
}) {
  if (!projects.length) {
    return (
      <div className="matrix-empty">
        <p>{t('comparison.empty')}</p>
        {onClearTable ? (
          <button type="button" className="btn btn--sm" onClick={onClearTable}>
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

  const sharedAxisMaxPp = computeChangeAxisMaxPp(projects.flatMap((p) => p.ranked));

  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={t('ptable.caption')}>
      <table className="dtable">
        <caption className="visually-hidden">{t('ptable.caption')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('comparison.col.projectTeam')}</th>
            <th scope="col" title={t('signal.quality.desc')}>
              {t('signal.quality.title')}
            </th>
            <th scope="col" title={t('signal.execution.desc')}>
              {t('signal.execution.title')}
            </th>
            <th scope="col" title={t('signal.reporting.desc')}>
              {t('signal.reporting.title')}
            </th>
            <th scope="col" title={t('ptable.col.changeTitle')}>
              {t('comparison.col.likeForLike')}
            </th>
            <th scope="col">{t('comparison.col.evidence')}</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => {
            const isOpen = expanded.has(p.project);
            const failed = p.bySignal.quality.filter((i) => i.code === 'failed-cases').length;
            const declined = p.bySignal.quality.filter((i) => i.code === 'declined').length;
            const qualityNote =
              p.quality === 'none'
                ? t('pq.none')
                : failed > 0
                  ? t('exec.quality.failed', { n: failed })
                  : declined > 0
                    ? t('pq.declined')
                    : t('pq.allPassed');
            const reportingText =
              gapCodes(p)
                .map((g) => t('pc.gap', { n: g.n, label: nested(coverageShort(g.bucket)) }))
                .join(' · ') || t('comparison.allStreamsCounted');

            return (
              <Fragment key={p.key}>
                <tr
                  id={`project-${p.key}`}
                  className={`drow drow--project drow--p-${p.status}${isOpen ? ' is-open' : ''}${selected === p.project ? ' is-selected' : ''}`}
                  onClick={(e) => {
                    if ((e.target as Element).closest('a,button')) return;
                    onOpen(p.project);
                  }}
                >
                  <th scope="row">
                    <div className="project-name-row">
                      <span className="project-name">{p.project}</span>
                      <span className="table-meta">{t('team.name', { team: p.team })}</span>
                    </div>
                    <div className="project-sub-row">
                      <span className={`status-inline status-inline--${p.status}`}>
                        {t(projectStatusLabel(p.status))}
                      </span>
                      <span className="table-meta" aria-hidden="true">·</span>
                      <button
                        type="button"
                        className="open-streams"
                        aria-expanded={isOpen}
                        onClick={() => onToggle(p.project)}
                      >
                        {isOpen
                          ? t('comparison.collapseStreams', { n: p.total })
                          : t('comparison.expandStreams', { n: p.total })}
                        <Icon name="chevron" size={12} className={isOpen ? 'flip' : undefined} />
                      </button>
                      <span
                        className="prow__glyphs"
                        role="img"
                        aria-label={p.ranked.map((s) => `${s.config.name}: ${t(stateLabel(displayState(s)))}`).join(sep())}
                      >
                        {p.ranked.map((s) => (
                          <StateGlyph key={s.key} state={displayState(s)} size={9} />
                        ))}
                      </span>
                    </div>
                  </th>
                  <td>
                    <div className="table-meta num">
                      {p.current > 0
                        ? t('comparison.countedCases', { current: p.current, total: p.total, cases: p.cases })
                        : t('comparison.countedNone', { total: p.total })}
                    </div>
                    <div className="table-quality-main">
                      <strong className={`num table-main${p.passRate === null ? ' muted' : ''}`}>{formatRate(p.passRate)}</strong>
                      <span className={`table-meta${failed > 0 ? ' negative' : ''}`}>{qualityNote}</span>
                    </div>
                  </td>
                  <td>
                    <ProjectExecutionCell p={p} />
                  </td>
                  <td>
                    <div className={p.current < p.total ? 'table-main' : ''}>{reportingText}</div>
      {/* Bounded 5-bucket qualification pips matching legend & stream rows (CQ-PA-05) */}
      <div className="pc__pips" aria-hidden="true">
        {p.ranked.length <= 16
          ? p.ranked.map((s) => {
              const b = coverageOf(s);
              return (
                <i
                  key={s.key}
                  className={`cov-pip cov-seg--${b}`}
                  data-cov-bucket={b}
                  title={`${s.config.name} ${s.config.environment}: ${t(coverageLabel(b))}`}
                />
              );
            })
          : (['counted', ...EXCLUSIONS] as CoverageBucket[])
              .map((b) => ({
                b,
                n: b === 'counted' ? p.current : (p.gapsByBucket[b] ?? 0),
              }))
              .filter((x) => x.n > 0)
              .map(({ b, n }) => (
                <i
                  key={b}
                  className={`cov-pip cov-pip--prop cov-seg--${b}`}
                  data-cov-bucket={b}
                  style={{ flexGrow: n }}
                  title={`${n} ${t(coverageLabel(b))}`}
                />
              ))}
      </div>
                  </td>
                  <td className={`table-change num${p.changePp !== null && p.changePp < -0.05 ? ' negative' : p.changePp !== null && p.changePp > 0.05 ? ' positive' : ''}`}>
                    {p.changePp === null ? (
                      <span className="muted">—</span>
                    ) : (
                      <>
                        <div>{formatSignedPp(p.changePp, 1)}</div>
                        {p.downStreams > 0 && <div className="table-meta">{t('ptable.down', { n: p.downStreams })}</div>}
                      </>
                    )}
                  </td>
                  <td className="evidence-cell">
                    <div className="evidence-links">
                      {(() => {
                        const leadStream = p.primary?.stream ?? p.lead;
                        const tiTarget = uninvestigatedFailuresTarget(leadStream);
                        if (!tiTarget) return null;
                        const tiId = `portfolio-ti-proj-${p.key}`;
                        return (
                          <a
                            id={tiId}
                            className="ti-action-link"
                            href={tiTarget.href}
                            data-testid={`investigate-ti-project-${p.key}`}
                            onClick={(e) => {
                              if (!shouldCaptureNavigationClick(e)) return;
                              capturePortfolioReturnState(tiTarget.project, tiId, undefined, {
                                targetStreamId: tiTarget.streamId,
                                targetHref: tiTarget.href,
                              });
                            }}
                          >
                            {t('pf.action.investigateTiShort', { n: tiTarget.count })}
                          </a>
                        );
                      })()}
                      <button
                        type="button"
                        className="text-button project-details-btn"
                        aria-haspopup="dialog"
                        aria-expanded={selected === p.project}
                        onClick={() => onOpen(p.project)}
                      >
                        {t('mgmt.projectDetails')}
                      </button>
                    </div>
                  </td>
                </tr>
                {isOpen &&
                  p.ranked.map((s) => (
                    <StreamTableRow
                      key={s.key}
                      s={s}
                      snapshot={snapshot}
                      now={now}
                      child
                      axisMaxPp={sharedAxisMaxPp}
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

// ------------------------------------------------------------------ Portfolio A: Action-First Executive Brief

export type CaseDistBucket = 'passed' | 'classified' | 'ti' | 'other';

export interface CaseDistribution {
  mode: 'cells' | 'segments';
  total: number;
  passed: number;
  classified: number;
  ti: number;
  other: number;
  items: { key: string; bucket: CaseDistBucket; weight: number }[];
}

/**
 * Bounded case-outcome distribution for Portfolio A (CQ-PA-04):
 * - For small runs (`total <= 30`), renders individual case cells (<= 30 DOM nodes).
 * - For large runs (`total > 30`), renders bounded proportional segments (<= 4 DOM nodes).
 */
export function computeCaseDistribution(s: StreamSnapshot): CaseDistribution | null {
  if (coverageOf(s) !== 'counted' || !s.latest || s.latest.counts.total <= 0) return null;
  const total = s.latest.counts.total;
  const passed = Math.max(0, Math.min(total, s.latest.counts.passed));
  const failed = Math.max(0, Math.min(total - passed, s.latest.counts.failed));
  const ti = Math.max(0, Math.min(failed, s.latest.defects.to_investigate));
  const classified = Math.max(0, failed - ti);
  const other = Math.max(0, total - passed - failed);

  if (total <= 30) {
    const items: { key: string; bucket: CaseDistBucket; weight: number }[] = [];
    for (let i = 0; i < passed; i += 1) items.push({ key: `p-${i}`, bucket: 'passed', weight: 1 });
    for (let i = 0; i < classified; i += 1) items.push({ key: `c-${i}`, bucket: 'classified', weight: 1 });
    for (let i = 0; i < ti; i += 1) items.push({ key: `t-${i}`, bucket: 'ti', weight: 1 });
    for (let i = 0; i < other; i += 1) items.push({ key: `o-${i}`, bucket: 'other', weight: 1 });
    return { mode: 'cells', total, passed, classified, ti, other, items };
  }

  const buckets: { bucket: CaseDistBucket; count: number }[] = [
    { bucket: 'passed', count: passed },
    { bucket: 'classified', count: classified },
    { bucket: 'ti', count: ti },
    { bucket: 'other', count: other },
  ];
  return {
    mode: 'segments',
    total,
    passed,
    classified,
    ti,
    other,
    items: buckets.filter((x) => x.count > 0).map((x) => ({ key: x.bucket, bucket: x.bucket, weight: x.count })),
  };
}

function isPriorityTieStream(a: StreamSnapshot, b: StreamSnapshot): boolean {
  if (displayState(a) !== displayState(b)) return false;
  const isCurrentA = a.availability === 'ok' && Boolean(a.latest) && a.freshness.state !== 'stale';
  const isCurrentB = b.availability === 'ok' && Boolean(b.latest) && b.freshness.state !== 'stale';
  if (isCurrentA !== isCurrentB) return false;
  const failedA = a.availability === 'ok' && a.latest ? a.latest.counts.failed : 0;
  const failedB = b.availability === 'ok' && b.latest ? b.latest.counts.failed : 0;
  if (failedA !== failedB) return false;
  const chA = a.availability === 'ok' ? (a.changePp ?? 0) : 0;
  const chB = b.availability === 'ok' ? (b.changePp ?? 0) : 0;
  return Math.abs(chA - chB) < 0.05;
}

/** Returns all top-priority peer projects tied with the leading project on severity, freshness, failed count, and change. */
export function detectPriorityTies(projects: ProjectSummary[]): ProjectSummary[] {
  const action = projects.filter((p) => p.status === 'attention');
  const followUp = projects.filter((p) => p.status === 'gaps');
  const pool = action.length > 0 ? action : followUp;
  if (pool.length < 2) return [];
  const lead = pool[0];
  const tied = pool.filter((p) => p.status === lead.status && isPriorityTieStream(p.lead, lead.lead));
  return tied.length >= 2 ? tied : [];
}

function buildCoverageSegments(summary: PortfolioSummary): { key: string; bucket: CoverageBucket; flex: number; title: string }[] {
  const c = summary.coverage;
  const gaps = EXCLUSIONS.filter((b) => c.buckets[b].length > 0);
  const barBuckets: CoverageBucket[] = ['counted', ...gaps];
  return c.total <= 24
    ? barBuckets.flatMap((b) =>
        c.buckets[b].map((s) => ({
          key: s.key,
          bucket: b,
          flex: 1,
          title: `${s.config.project} · ${s.config.name} ${s.config.environment}: ${t(coverageLabel(b))}`,
        })),
      )
    : barBuckets
        .filter((b) => c.buckets[b].length > 0)
        .map((b) => ({
          key: b,
          bucket: b,
          flex: c.buckets[b].length,
          title: `${c.buckets[b].length} ${t(coverageLabel(b))}`,
        }));
}

function buildBriefHeadline(lead: ProjectSummary, leadStream: StreamSnapshot): string {
  const sig = signalsOf(leadStream);
  const streamLabel = `${leadStream.config.name} ${leadStream.config.environment}`;
  const tiTarget = uninvestigatedFailuresTarget(leadStream);
  if (sig.reporting === 'counted' && leadStream.latest) {
    if (tiTarget) {
      return t('pf.brief.headlineFailedTi', {
        stream: streamLabel,
        rate: formatRate(leadStream.latest.passRate),
        ti: tiTarget.count,
      });
    }
    if (leadStream.latest.counts.failed > 0) {
      return t('pf.brief.headlineFailedAll', {
        stream: streamLabel,
        rate: formatRate(leadStream.latest.passRate),
        failed: leadStream.latest.counts.failed,
      });
    }
    if (leadStream.changePp !== null && leadStream.changePp < -0.05) {
      return t('pf.brief.headlineDeclined', {
        stream: streamLabel,
        pp: formatSignedPp(leadStream.changePp, 1),
        rate: formatRate(leadStream.latest.passRate),
      });
    }
  }
  if (sig.execution === 'interrupted' && leadStream.latest) {
    if (leadStream.previous) {
      return t('pf.brief.headlineInterruptedOf', {
        stream: streamLabel,
        ran: leadStream.latest.counts.total,
        expected: leadStream.previous.counts.total,
      });
    }
    return t('pf.brief.headlineInterrupted', {
      stream: streamLabel,
      ran: leadStream.latest.counts.total,
    });
  }
  return lead.action ? t(shortAction(lead.action)) : t('action.none');
}

function SecondaryExecutionFollowUp({
  stream,
  multiProject,
  snapshot,
}: {
  stream: StreamSnapshot;
  multiProject: boolean;
  snapshot: PortfolioSnapshot;
}) {
  const sig = signalsOf(stream);
  const l = stream.latest;
  const ev = evidenceFor(stream, snapshot);
  const compareHref =
    sig.execution === 'interrupted' && l
      ? projectHref(stream.config.project, 'compare', {
          scope: `stream:${stream.config.id}`,
          cand: String(l.launchId),
          ...(stream.previous ? { base: String(stream.previous.launchId) } : {}),
        })
      : null;
  const detailHref = streamHref(stream.config.project, stream.config.id);
  const ctaId = `portfolio-brief-exec-${stream.key}`;
  const detailText =
    sig.execution === 'interrupted' && l
      ? stream.previous
        ? t('comparison.partialOf', { ran: l.counts.total, expected: stream.previous.counts.total })
        : t('comparison.partialRan', { ran: l.counts.total })
      : sig.execution
        ? t(`sigfilter.${sig.execution}`)
        : '';

  return (
    <div className="brief-secondary-exec" data-testid="secondary-execution-row">
      <div className="brief-secondary-exec__main">
        <span className="brief-secondary-exec__eyebrow">
          <i className={`mark mark--xs cov-seg--${coverageOf(stream)}`} data-cov-bucket={coverageOf(stream)} aria-hidden="true" />
          {t('pf.brief.secondaryExecLabel')}
        </span>
        <div className="brief-secondary-exec__text">
          <strong>
            {multiProject ? `${stream.config.project} · ` : ''}
            {stream.config.name}
          </strong>{' '}
          <span className="env">{stream.config.environment}</span>
          <span className="brief-sep" aria-hidden="true">·</span>
          <span className="tone-critical">
            {sig.execution ? t(`sigfilter.${sig.execution}`) : t(coverageLabel(coverageOf(stream)))}
          </span>
          {detailText && (
            <>
              <span className="brief-sep" aria-hidden="true">·</span>
              <span className="num">{detailText}</span>
            </>
          )}
          <span className="brief-sep" aria-hidden="true">·</span>
          <span className="muted">{t('comparison.notCounted')}</span>
        </div>
      </div>
      <div className="brief-secondary-exec__actions">
        {compareHref ? (
          <a
            id={ctaId}
            className="btn btn--sm"
            href={compareHref}
            data-testid="brief-inspect-interrupted"
            onClick={(e) => {
              if (!shouldCaptureNavigationClick(e)) return;
              capturePortfolioReturnState(stream.config.project, ctaId, undefined, {
                targetStreamId: stream.config.id,
                targetHref: compareHref,
              });
            }}
          >
            {t('pf.brief.inspectInterrupted')}
          </a>
        ) : (
          <a
            id={ctaId}
            className="btn btn--sm"
            href={detailHref}
            onClick={(e) => {
              if (!shouldCaptureNavigationClick(e)) return;
              capturePortfolioReturnState(stream.config.project, ctaId, undefined, {
                targetStreamId: stream.config.id,
                targetHref: detailHref,
              });
            }}
          >
            {t('cx.streamDetail')}
          </a>
        )}
        {ev.runId !== null && (
          <ExternalLink className="run-link" href={ev.href} title={t(ev.caption)}>
            {t(ev.linkLabel)}
          </ExternalLink>
        )}
      </div>
    </div>
  );
}

export function PortfolioActionBrief({
  scope,
  summary,
  counts,
  signals,
  projects,
  totalInPortfolio,
  snapshot,
  filters,
  inTable,
  selected,
  onFilter,
  onOpen,
  onClearScope,
  onSwitchStreams,
}: {
  scope: StreamSnapshot[];
  summary: PortfolioSummary;
  counts: ProjectCounts;
  signals: SignalCounts;
  projects: ProjectSummary[];
  totalInPortfolio: number;
  snapshot: PortfolioSnapshot;
  filters: Filters;
  inTable: Set<string>;
  selected: string;
  onFilter: (c: CrossFilter) => void;
  onOpen: (project: string) => void;
  onClearScope: () => void;
  onSwitchStreams: () => void;
}) {
  const [showAllNext, setShowAllNext] = useState(false);
  const [showAllTied, setShowAllTied] = useState(false);

  const c = summary.coverage;
  const agg = summary.aggregate;
  const notCounted = c.total - c.counted;
  const gaps = EXCLUSIONS.filter((b) => c.buckets[b].length > 0);
  const segments = buildCoverageSegments(summary);
  const executionProblems = signals.interrupted + signals.setupFailures + signals.noCases;
  const unavailableCount = c.buckets.unavailable.length;
  const hasUnavailable = unavailableCount > 0;
  const currentWithLatestRun = c.onTime;
  const staleWithLatestRun = c.buckets.overdue.length;
  const overdueOnlyExec = signals.withLatestRun > 0 && currentWithLatestRun === 0 && staleWithLatestRun > 0;

  const action = projects.filter((p) => p.status === 'attention');
  const followUp = projects.filter((p) => p.status === 'gaps');
  const lead = action[0] ?? followUp[0] ?? null;
  const leadStream = lead ? lead.primary?.stream ?? lead.lead : null;
  const leadSeverity = leadStream ? displayState(leadStream) : null;
  const leadSignal: Signal = lead?.primary?.signal ?? 'reporting';
  const leadEv = leadStream ? evidenceFor(leadStream, snapshot) : null;
  const leadTiTarget = leadStream ? uninvestigatedFailuresTarget(leadStream) : null;
  const leadTiControlId = lead ? `portfolio-ti-lead-${lead.key}` : '';
  const leadInterruptedHref =
    leadStream && signalsOf(leadStream).execution === 'interrupted' && leadStream.latest
      ? projectHref(leadStream.config.project, 'compare', {
          scope: `stream:${leadStream.config.id}`,
          cand: String(leadStream.latest.launchId),
          ...(leadStream.previous ? { base: String(leadStream.previous.launchId) } : {}),
        })
      : null;

  const tiedProjects = detectPriorityTies(projects);
  const briefState: 'empty' | 'zero' | 'healthy' | 'ties' | 'mixed' =
    scope.length === 0
      ? 'empty'
      : c.counted === 0
        ? 'zero'
        : action.length === 0 && followUp.length === 0
          ? 'healthy'
          : tiedProjects.length >= 2
            ? 'ties'
            : 'mixed';

  const remainder = lead ? (lead.status === 'attention' ? action.slice(1) : followUp.slice(1)) : [];
  const dist = leadStream && briefState === 'mixed' ? computeCaseDistribution(leadStream) : null;

  // Secondary execution follow-up: surface highest-priority execution-problem stream not already primary.
  const execStreams = [...scope]
    .filter((s) => signalsOf(s).execution !== null)
    .sort(triageCompare);
  const primaryStreamKeys = new Set<string>(
    briefState === 'ties'
      ? tiedProjects.slice(0, showAllTied ? tiedProjects.length : 4).map((p) => (p.primary?.stream ?? p.lead).key)
      : briefState === 'mixed' && leadStream
        ? [leadStream.key]
        : [],
  );
  const secondaryExecStream = execStreams.find((s) => !primaryStreamKeys.has(s.key)) ?? null;

  const failedTarget: CrossFilter = { kind: 'sig', values: ['failed-cases'] };
  const execTarget: CrossFilter = { kind: 'sig', values: [...EXECUTION_FILTERS] };
  const notCountedTarget: CrossFilter = { kind: 'coverage', values: [...EXCLUSIONS] };
  const attentionTarget: CrossFilter = { kind: 'pstatus', values: ['attention'] };

  const execParts = [
    signals.interrupted > 0 ? t('exec.execution.short.interrupted', { n: signals.interrupted }) : null,
    signals.setupFailures > 0 ? t('exec.execution.short.setup-failure', { n: signals.setupFailures }) : null,
    signals.noCases > 0 ? t('exec.execution.short.no-cases', { n: signals.noCases }) : null,
    signals.running > 0 ? t('exec.execution.runningAtSnapshot', { n: signals.running }) : null,
    hasUnavailable ? t('exec.execution.unknownPartial', { n: unavailableCount }) : null,
  ].filter(Boolean) as string[];

  return (
    <section
      className={`action-brief action-brief--${briefState}`}
      data-testid="portfolio-action-brief"
      data-brief-state={briefState}
      aria-label={t('pf.brief.aria')}
    >
      {/* Left column: Action-first executive brief */}
      <div className="brief-primary">
        {briefState === 'empty' && (
          <div className="brief-card brief-card--neutral">
            <h2 className="brief-headline">{t('mgmt.scopeEmptySub')}</h2>
            <p className="brief-sub">{t('mgmt.scopeEmptyBody')}</p>
            {totalInPortfolio > 0 && (
              <div className="brief-actions">
                <button type="button" className="btn btn--primary btn--sm" onClick={onClearScope}>
                  {t('scope.clear')}
                </button>
              </div>
            )}
          </div>
        )}

        {briefState === 'zero' && (
          <div className="brief-card brief-card--zero">
            <div className="brief-head">
              <span className="label">{t('signal.reporting.title')}</span>
              <span className="severity-pill severity-pill--stale">
                {t('pf.brief.countedOfApplicable', { counted: 0, total: c.total })}
              </span>
            </div>
            <h2 className="brief-headline">{t('pf.brief.headlineZeroCounted', { total: c.total })}</h2>
            <p className="brief-sub">{t('pf.brief.zeroCountedSub')}</p>
            {gaps.length > 0 && (
              <ul className="gap-list brief-gap-list" aria-label={t('exec.reporting.dropsAria')}>
                {gaps.map((b) => {
                  const target: CrossFilter = { kind: 'coverage', values: [b] };
                  return (
                    <li key={b}>
                      <button
                        type="button"
                        className="gap-btn"
                        title={t(coverageExplain(b))}
                        onClick={() => onFilter(target)}
                      >
                        <i className={`mark cov-seg--${b}`} data-cov-bucket={b} aria-hidden="true" />
                        <b className="num">{c.buckets[b].length}</b>
                        <span>{t(coverageLabel(b))}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="brief-actions">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => onFilter(notCountedTarget)}
              >
                {t('pf.brief.viewNotCounted', { n: notCounted })}
              </button>
              {lead && (
                <button
                  type="button"
                  id={`mrow-${lead.key}`}
                  className="btn btn--sm"
                  aria-haspopup="dialog"
                  aria-expanded={selected === lead.project}
                  onClick={() => onOpen(lead.project)}
                >
                  {t('mgmt.projectDetails')}
                </button>
              )}
            </div>
            {secondaryExecStream && (
              <SecondaryExecutionFollowUp stream={secondaryExecStream} multiProject={projects.length > 1} snapshot={snapshot} />
            )}
          </div>
        )}

        {briefState === 'healthy' && (
          <div className="brief-card brief-card--healthy">
            <div className="brief-head">
              <span className="label">{t('signal.quality.title')}</span>
              <span className="severity-pill severity-pill--healthy">
                <StateGlyph state="Healthy" size={10} />
                {t('state.Healthy.label')}
              </span>
            </div>
            <h2 className="brief-headline">{t('pf.brief.headlineHealthy', { projects: projects.length })}</h2>
            <p className="brief-sub">{t('pf.brief.healthySub')}</p>
            <div className="brief-meta-line num">
              <span>{t('pf.brief.countedOfApplicable', { counted: c.counted, total: c.total })}</span>
              <span className="brief-sep" aria-hidden="true">·</span>
              <span>
                {formatRate(agg.rate)} ({formatInt(agg.passed)}/{formatInt(agg.total)})
              </span>
              {agg.likeForLikePp !== null && (
                <>
                  <span className="brief-sep" aria-hidden="true">·</span>
                  <span>
                    {formatSignedPp(agg.likeForLikePp, 1)} ({t('exec.quality.likeForLikeAcross', { n: agg.pairedStreams })})
                  </span>
                </>
              )}
            </div>
            <div className="brief-actions">
              <button type="button" className="btn btn--sm" onClick={onSwitchStreams}>
                {t('pf.brief.compareAllStreams', { n: c.total })}
              </button>
            </div>
          </div>
        )}

        {briefState === 'ties' && (
          <div className="brief-card brief-card--ties">
            <div className="brief-head">
              <span className="label">{t('mgmt.title')}</span>
              {leadSeverity && (
                <span className={`severity-pill severity-pill--${leadSeverity.toLowerCase()}`}>
                  <StateGlyph state={leadSeverity} size={10} />
                  {t(stateLabel(leadSeverity))}
                </span>
              )}
              <details className="disclosure brief-order-rule">
                <summary>
                  {t('mgmt.whyOrder')}
                  <Icon name="chevron" size={12} className="disclosure__icon" />
                </summary>
                <p>{t('mgmt.whyOrderBody')}</p>
              </details>
            </div>
            <h2 className="brief-headline brief-headline--ties">
              {t('pf.brief.tiedBanner', { n: tiedProjects.length })}
            </h2>
            <div className="brief-tied-list">
              {(showAllTied ? tiedProjects : tiedProjects.slice(0, 4)).map((p, idx) => {
                const s = p.primary?.stream ?? p.lead;
                const tiTarget = uninvestigatedFailuresTarget(s);
                const ev = evidenceFor(s, snapshot);
                const impactText = p.primary ? t(p.primary.impact) || t(p.primary.title) : '';
                const tiId = `portfolio-ti-tied-${p.key}`;
                return (
                  <article
                    key={p.key}
                    className={`brief-tied-row${selected === p.project ? ' is-selected' : ''}`}
                    data-testid="brief-tied-peer"
                  >
                    <span className="brief-tied-rank num">{idx + 1}</span>
                    <div className="brief-tied-body">
                      <div className="brief-tied-title">
                        <strong>{p.project}</strong>
                        <span className="table-meta">{t('team.name', { team: p.team })}</span>
                        <span className="brief-sep" aria-hidden="true">·</span>
                        <span>
                          {s.config.name} <span className="env">{s.config.environment}</span>
                        </span>
                      </div>
                      {impactText && (
                        <div className="brief-tied-impact num">
                          <ImpactSegments text={impactText} />
                          {!inTable.has(p.project) && <span className="outside-tag"> · {t('mgmt.outsideTable')}</span>}
                        </div>
                      )}
                    </div>
                    <div className="brief-tied-actions">
                      {tiTarget && (
                        <a
                          id={tiId}
                          className="ti-action-link"
                          href={tiTarget.href}
                          data-testid={idx === 0 ? 'investigate-ti-lead' : `investigate-ti-next-${p.key}`}
                          onClick={(e) => {
                            if (!shouldCaptureNavigationClick(e)) return;
                            capturePortfolioReturnState(tiTarget.project, tiId, undefined, {
                              targetStreamId: tiTarget.streamId,
                              targetHref: tiTarget.href,
                            });
                          }}
                        >
                          {t('pf.action.investigateTiShort', { n: tiTarget.count })}
                        </a>
                      )}
                      <button
                        type="button"
                        id={`mrow-${p.key}`}
                        className="text-button"
                        aria-haspopup="dialog"
                        aria-expanded={selected === p.project}
                        onClick={() => onOpen(p.project)}
                      >
                        {t('mgmt.projectDetails')}
                      </button>
                      {ev.runId !== null && (
                        <ExternalLink className="run-link" href={ev.href} title={t(ev.caption)}>
                          {t(ev.linkLabel)}
                        </ExternalLink>
                      )}
                    </div>
                  </article>
                );
              })}
              {tiedProjects.length > 4 && (
                <button
                  type="button"
                  className="text-button next-more"
                  onClick={() => setShowAllTied((v) => !v)}
                >
                  {showAllTied
                    ? t('mgmt.showFewerProjects')
                    : t('mgmt.showMoreProjects', { n: tiedProjects.length - 4 })}
                </button>
              )}
            </div>
            {secondaryExecStream && (
              <SecondaryExecutionFollowUp stream={secondaryExecStream} multiProject={projects.length > 1} snapshot={snapshot} />
            )}
          </div>
        )}

        {briefState === 'mixed' && lead && leadStream && leadSeverity && leadEv && (
          <div className={`brief-card brief-card--${leadSeverity.toLowerCase()}${selected === lead.project ? ' is-selected' : ''}`}>
            <div className="brief-head">
              <span className="label">
                {lead.status === 'attention' ? t('mgmt.firstFollowUp') : t('mgmt.firstReporting')}
              </span>
              <span className={`severity-pill severity-pill--${leadSeverity.toLowerCase()}`}>
                <StateGlyph state={leadSeverity} size={10} />
                {t(stateLabel(leadSeverity))}
              </span>
              <SignalTag signal={leadSignal} />
              <details className="disclosure brief-order-rule">
                <summary>
                  {t('mgmt.whyOrder')}
                  <Icon name="chevron" size={12} className="disclosure__icon" />
                </summary>
                <p>{t('mgmt.whyOrderBody')}</p>
              </details>
            </div>

            <h2 className="brief-headline">{buildBriefHeadline(lead, leadStream)}</h2>

            <div className="brief-meta-line">
              <strong>{lead.project}</strong>
              <span className="brief-sep" aria-hidden="true">·</span>
              <span>{t('team.name', { team: lead.team })}</span>
              {leadStream.latest && (
                <>
                  <span className="brief-sep" aria-hidden="true">·</span>
                  <span className="num">#{leadStream.latest.launchId}</span>
                </>
              )}
              {leadStream.previous && leadStream.changePp !== null && (
                <>
                  <span className="brief-sep" aria-hidden="true">·</span>
                  <span className={`num${leadStream.changePp < -0.05 ? ' negative' : leadStream.changePp > 0.05 ? ' positive' : ''}`}>
                    {formatSignedPp(leadStream.changePp, 1)} ({t('pf.brief.vsBaseline', { id: leadStream.previous.launchId })})
                  </span>
                  {leadStream.latest && leadStream.latest.counts.failed !== leadStream.previous.counts.failed && (
                    <>
                      <span className="brief-sep" aria-hidden="true">·</span>
                      <span className="num">
                        {t('pf.brief.failedShift', {
                          from: leadStream.previous.counts.failed,
                          to: leadStream.latest.counts.failed,
                        })}
                      </span>
                    </>
                  )}
                </>
              )}
              {!inTable.has(lead.project) && <span className="outside-tag">{t('mgmt.outsideTable')}</span>}
            </div>

            {/* Bounded case outcome distribution bar (CQ-PA-04) */}
            {dist && (
              <div
                className="brief-dist"
                data-testid="case-distribution-bar"
                data-dist-mode={dist.mode}
                data-dist-total={String(dist.total)}
              >
                <div
                  className={`brief-dist__track brief-dist__track--${dist.mode}`}
                  role="img"
                  aria-label={t('pf.brief.distAria', {
                    passed: dist.passed,
                    classified: dist.classified,
                    ti: dist.ti,
                    total: dist.total,
                  })}
                >
                  {dist.items.map((item) => (
                    <span
                      key={item.key}
                      className={`brief-dist__unit brief-dist__unit--${item.bucket}`}
                      style={dist.mode === 'segments' ? { flexGrow: item.weight } : undefined}
                    />
                  ))}
                </div>
                <div className="brief-dist__legend num">
                  <span className="brief-dist__item">
                    <i className="brief-dist__dot brief-dist__unit--passed" aria-hidden="true" />
                    {t('pf.brief.distPassed', { n: dist.passed })}
                  </span>
                  {dist.classified > 0 && (
                    <span className="brief-dist__item">
                      <i className="brief-dist__dot brief-dist__unit--classified" aria-hidden="true" />
                      {t('pf.brief.distClassified', { n: dist.classified })}
                    </span>
                  )}
                  {dist.ti > 0 && (
                    <span className="brief-dist__item brief-dist__item--ti">
                      <i className="brief-dist__dot brief-dist__unit--ti" aria-hidden="true" />
                      {t('pf.brief.distTi', { n: dist.ti })}
                    </span>
                  )}
                  {dist.other > 0 && (
                    <span className="brief-dist__item">
                      <i className="brief-dist__dot brief-dist__unit--other" aria-hidden="true" />
                      {t('pf.brief.distOther', { n: dist.other })}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="brief-actions">
              {leadTiTarget && (
                <a
                  id={leadTiControlId}
                  className="btn btn--primary btn--sm"
                  href={leadTiTarget.href}
                  data-testid="investigate-ti-lead"
                  onClick={(e) => {
                    if (!shouldCaptureNavigationClick(e)) return;
                    capturePortfolioReturnState(leadTiTarget.project, leadTiControlId, undefined, {
                      targetStreamId: leadTiTarget.streamId,
                      targetHref: leadTiTarget.href,
                    });
                  }}
                >
                  {t('pf.action.investigateTi', { n: leadTiTarget.count })}
                </a>
              )}
              {!leadTiTarget && leadInterruptedHref && (
                <a
                  id={`portfolio-interrupted-lead-${lead.key}`}
                  className="btn btn--primary btn--sm"
                  href={leadInterruptedHref}
                  data-testid="brief-inspect-interrupted"
                  onClick={(e) => {
                    if (!shouldCaptureNavigationClick(e)) return;
                    capturePortfolioReturnState(leadStream.config.project, `portfolio-interrupted-lead-${lead.key}`, undefined, {
                      targetStreamId: leadStream.config.id,
                      targetHref: leadInterruptedHref,
                    });
                  }}
                >
                  {t('pf.brief.inspectInterrupted')}
                </a>
              )}
              <button
                type="button"
                id={`mrow-${lead.key}`}
                className={leadTiTarget || leadInterruptedHref ? 'btn btn--sm' : 'btn btn--primary btn--sm'}
                aria-haspopup="dialog"
                aria-expanded={selected === lead.project}
                onClick={() => onOpen(lead.project)}
              >
                {t('mgmt.projectDetails')}
              </button>
              <a
                id={`portfolio-brief-detail-${leadStream.key}`}
                className="detail-link"
                href={streamHref(leadStream.config.project, leadStream.config.id)}
                onClick={(e) => {
                  if (!shouldCaptureNavigationClick(e)) return;
                  capturePortfolioReturnState(leadStream.config.project, `portfolio-brief-detail-${leadStream.key}`, undefined, {
                    targetStreamId: leadStream.config.id,
                    targetHref: streamHref(leadStream.config.project, leadStream.config.id),
                  });
                }}
              >
                {t('cx.streamDetail')}
              </a>
              <ExternalLink className="run-link" href={leadEv.href} title={t(leadEv.caption)}>
                {evidenceLinkLabel(leadEv)}
              </ExternalLink>
            </div>

            {secondaryExecStream && (
              <SecondaryExecutionFollowUp stream={secondaryExecStream} multiProject={projects.length > 1} snapshot={snapshot} />
            )}

            {remainder.length > 0 && (
              <div className="brief-next-strip">
                <span className="label">{t('mgmt.nextInPriority')}</span>
                <div className="brief-next-list">
                  {(showAllNext ? remainder : remainder.slice(0, 2)).map((p, idx) => {
                    const s = p.primary?.stream ?? p.lead;
                    const tiTarget = uninvestigatedFailuresTarget(s);
                    const tiId = `portfolio-ti-next-${p.key}`;
                    return (
                      <div key={p.key} className="brief-next-item">
                        <span className="brief-next-rank num">#{idx + 2}</span>
                        <span className="brief-next-name">
                          <strong>{p.project}</strong> · {s.config.name} <span className="env">{s.config.environment}</span>
                        </span>
                        <span className="brief-next-actions">
                          {tiTarget && (
                            <a
                              id={tiId}
                              className="ti-action-link"
                              href={tiTarget.href}
                              data-testid={`investigate-ti-next-${p.key}`}
                              onClick={(e) => {
                                if (!shouldCaptureNavigationClick(e)) return;
                                capturePortfolioReturnState(tiTarget.project, tiId, undefined, {
                                  targetStreamId: tiTarget.streamId,
                                  targetHref: tiTarget.href,
                                });
                              }}
                            >
                              {t('pf.action.investigateTiShort', { n: tiTarget.count })}
                            </a>
                          )}
                          <button
                            type="button"
                            id={`mrow-${p.key}`}
                            className="text-button"
                            aria-haspopup="dialog"
                            aria-expanded={selected === p.project}
                            onClick={() => onOpen(p.project)}
                          >
                            {t('mgmt.projectDetails')}
                          </button>
                        </span>
                      </div>
                    );
                  })}
                  {remainder.length > 2 && (
                    <button type="button" className="text-button" onClick={() => setShowAllNext((v) => !v)}>
                      {showAllNext
                        ? t('mgmt.showFewerProjects')
                        : t('mgmt.showMoreProjects', { n: remainder.length - 2 })}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right column: Compact Portfolio Roll-up Card (4 strictly separated denominators) */}
      <aside className="brief-rollup" aria-label={t('exec.aria')}>
        <div className="rollup-row rollup-row--quality">
          <div className="rollup-cell">
            <span className="label">{t('signal.quality.title')}</span>
            <div className="rollup-metric">
              <strong className={`num${agg.rate === null ? ' muted' : ''}`}>{formatRate(agg.rate)}</strong>
              <span className="rollup-sub num">
                {c.counted === 0
                  ? t('exec.quality.noCounted')
                  : `${formatInt(agg.passed)}/${formatInt(agg.total)}`}
              </span>
            </div>
            <div className="rollup-detail num">
              {c.total === 0 ? (
                t('exec.noStreamsInScope')
              ) : c.counted === 0 ? (
                t('exec.reporting.excludedHeading', { n: notCounted })
              ) : agg.likeForLikePp !== null ? (
                <>
                  <b className={agg.likeForLikePp < -0.05 ? 'negative' : agg.likeForLikePp > 0.05 ? 'positive' : ''}>
                    {formatSignedPp(agg.likeForLikePp, 1)}
                  </b>{' '}
                  {t('exec.quality.likeForLikeAcross', { n: agg.pairedStreams })}
                </>
              ) : (
                t('exec.quality.noLikeForLike')
              )}
            </div>
            {signals.failedCases > 0 && (
              <button
                type="button"
                className={`text-button rollup-link${isCrossFilterActive(filters, failedTarget) ? ' is-on' : ''}`}
                aria-pressed={isCrossFilterActive(filters, failedTarget)}
                onClick={() => onFilter(failedTarget)}
              >
                {t('pf.brief.streamsWithFailures', { n: signals.failedCases })}
              </button>
            )}
          </div>

          <div className="rollup-cell">
            <span className="label">{t('signal.reporting.title')}</span>
            <div className="rollup-metric">
              <strong className="num">
                {c.counted} <small>{t('exec.ofTotal', { total: c.total })}</small>
              </strong>
              <span className="rollup-sub">{t('exec.reporting.countedTitle')}</span>
            </div>
            {segments.length > 0 && (
              <div className="coverage-bar rollup-cov-bar" aria-hidden="true">
                {segments.map((seg) => (
                  <span
                    key={seg.key}
                    className={`cov-seg cov-seg--${seg.bucket}`}
                    data-cov-bucket={seg.bucket}
                    style={{ flex: seg.flex }}
                    title={seg.title}
                  />
                ))}
              </div>
            )}
            {gaps.length > 0 && (
              <div className="rollup-gaps">
                {gaps.map((b) => {
                  const target: CrossFilter = { kind: 'coverage', values: [b] };
                  const active = isCrossFilterActive(filters, target);
                  return (
                    <button
                      key={b}
                      type="button"
                      className={`gap-btn gap-btn--sm${active ? ' is-on' : ''}`}
                      aria-pressed={active}
                      title={t(coverageExplain(b))}
                      onClick={() => onFilter(target)}
                    >
                      <i className={`mark cov-seg--${b}`} data-cov-bucket={b} aria-hidden="true" />
                      <b className="num">{c.buckets[b].length}</b>
                      <span>{t(coverageLabel(b))}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {notCounted > 0 && (
              <button
                type="button"
                className={`text-button rollup-link${isCrossFilterActive(filters, notCountedTarget) ? ' is-on' : ''}`}
                aria-pressed={isCrossFilterActive(filters, notCountedTarget)}
                onClick={() => onFilter(notCountedTarget)}
              >
                {t('pf.brief.viewNotCounted', { n: notCounted })}
              </button>
            )}
          </div>
        </div>

        <div className="rollup-row rollup-row--bottom">
          <div className="rollup-cell">
            <span className="label">{t('signal.execution.title')}</span>
            {c.total === 0 || signals.withLatestRun === 0 || overdueOnlyExec ? (
              <div className="rollup-metric">
                <strong className="num muted">—</strong>
                <span className="rollup-sub">
                  {c.total === 0
                    ? t('exec.noStreamsInScope')
                    : signals.withLatestRun === 0
                      ? hasUnavailable
                        ? t('exec.execution.unknownUnavailable')
                        : t('exec.execution.noCompletedRuns')
                      : t('comparison.execNotCurrent')}
                </span>
              </div>
            ) : (
              <div className="rollup-metric">
                <strong className="num">{t('exec.xOfY', { x: executionProblems, y: signals.withLatestRun })}</strong>
                <span className="rollup-sub">{t('exec.execution.latestProblems')}</span>
              </div>
            )}
            {execParts.length > 0 && <div className="rollup-detail">{execParts.join(' · ')}</div>}
            {executionProblems > 0 && (
              <button
                type="button"
                className={`text-button rollup-link${isCrossFilterActive(filters, execTarget) ? ' is-on' : ''}`}
                aria-pressed={isCrossFilterActive(filters, execTarget)}
                onClick={() => onFilter(execTarget)}
              >
                {t('exec.execution.showProblems')}
              </button>
            )}
          </div>

          <div className="rollup-cell">
            <span className="label">{t('exec.health.label')}</span>
            <div className="rollup-metric">
              <strong className={`num${projects.length === 0 ? ' muted' : ''}`}>
                {projects.length === 0 ? '—' : t('exec.xOfY', { x: counts.byStatus.attention, y: projects.length })}
              </strong>
              <span className="rollup-sub">
                {projects.length === 0 ? t('exec.health.noProjectsInScope') : t('exec.health.needAction')}
              </span>
            </div>
            {projects.length > 0 && (
              <div className="rollup-detail">
                {t('exec.health.gapsAndOntrack', { gaps: counts.byStatus.gaps, ontrack: counts.byStatus.ontrack })}
              </div>
            )}
            <div className="rollup-foot-actions">
              {counts.byStatus.attention > 0 && (
                <button
                  type="button"
                  className={`text-button rollup-link${isCrossFilterActive(filters, attentionTarget) ? ' is-on' : ''}`}
                  aria-pressed={isCrossFilterActive(filters, attentionTarget)}
                  onClick={() => onFilter(attentionTarget)}
                >
                  {t('exec.health.showInTable', { n: counts.byStatus.attention })}
                </button>
              )}
              <button type="button" className="text-button rollup-link" onClick={onSwitchStreams}>
                {t('pf.brief.compareAllStreams', { n: c.total })} →
              </button>
            </div>
          </div>
        </div>
      </aside>
    </section>
  );
}

// ------------------------------------------------------------------ Portfolio B: Compact Global Summary Strip

export function PortfolioCompactStrip({
  summary,
  counts,
  signals,
  projects,
  filters,
  selected = '',
  onFilter,
  onOpen,
  onSwitchProjects,
}: {
  summary: PortfolioSummary;
  counts: ProjectCounts;
  signals: SignalCounts;
  projects: ProjectSummary[];
  filters: Filters;
  selected?: string;
  onFilter: (c: CrossFilter) => void;
  onOpen?: (project: string) => void;
  onSwitchProjects: () => void;
}) {
  const c = summary.coverage;
  const agg = summary.aggregate;
  const notCounted = c.total - c.counted;
  const gaps = EXCLUSIONS.filter((b) => c.buckets[b].length > 0);
  const segments = buildCoverageSegments(summary);
  const executionProblems = signals.interrupted + signals.setupFailures + signals.noCases;
  const unavailableCount = c.buckets.unavailable.length;
  const hasUnavailable = unavailableCount > 0;
  const currentWithLatestRun = c.onTime;
  const staleWithLatestRun = c.buckets.overdue.length;
  const overdueOnlyExec = signals.withLatestRun > 0 && currentWithLatestRun === 0 && staleWithLatestRun > 0;
  const notCountedTarget: CrossFilter = { kind: 'coverage', values: [...EXCLUSIONS] };
  const execTarget: CrossFilter = { kind: 'sig', values: [...EXECUTION_FILTERS] };
  const attentionProjects = projects.filter((p) => p.status !== 'ontrack').slice(0, 3);

  return (
    <section
      className="compact-strip"
      data-testid="portfolio-compact-strip"
      aria-label={t('pf.cmp.stripAria')}
    >
      {/* Reporting confidence */}
      <div className="compact-strip__cell compact-strip__cell--cov">
        <div className="compact-strip__top">
          <span className="label">{t('signal.reporting.title')}</span>
          <strong className="num compact-strip__val">
            {c.counted} <small>{t('exec.ofTotal', { total: c.total })}</small>
          </strong>
        </div>
        {segments.length > 0 && (
          <div className="coverage-bar compact-strip__bar" aria-hidden="true">
            {segments.map((seg) => (
              <span
                key={seg.key}
                className={`cov-seg cov-seg--${seg.bucket}`}
                data-cov-bucket={seg.bucket}
                style={{ flex: seg.flex }}
                title={seg.title}
              />
            ))}
          </div>
        )}
        <div className="compact-strip__sub">
          {gaps.length > 0 ? (
            gaps.map((b) => (
              <button
                key={b}
                type="button"
                className={`compact-gap-chip${isCrossFilterActive(filters, { kind: 'coverage', values: [b] }) ? ' is-on' : ''}`}
                title={t(coverageExplain(b))}
                onClick={() => onFilter({ kind: 'coverage', values: [b] })}
              >
                <i className={`mark mark--xs cov-seg--${b}`} data-cov-bucket={b} aria-hidden="true" />
                <span className="num">{c.buckets[b].length}</span>
                <span>{t(coverageLabel(b))}</span>
              </button>
            ))
          ) : (
            <span>{c.total > 0 ? t('exec.reporting.allCounted') : t('exec.reporting.noStreams')}</span>
          )}
          {notCounted > 0 && (
            <button
              type="button"
              className="text-button compact-strip__inline-btn"
              onClick={() => onFilter(notCountedTarget)}
            >
              {t('pf.brief.viewNotCounted', { n: notCounted })}
            </button>
          )}
        </div>
      </div>

      {/* Test quality */}
      <div className="compact-strip__cell">
        <span className="label">{t('signal.quality.title')}</span>
        <div className="compact-strip__metric">
          <strong className={`num compact-strip__val${agg.rate === null ? ' muted' : ''}`}>
            {formatRate(agg.rate)}
          </strong>
          {agg.likeForLikePp !== null && (
            <span className={`num compact-strip__delta${agg.likeForLikePp < -0.05 ? ' negative' : agg.likeForLikePp > 0.05 ? ' positive' : ''}`}>
              {formatSignedPp(agg.likeForLikePp, 1)}
            </span>
          )}
        </div>
        <div className="compact-strip__sub num">
          {c.counted === 0
            ? t('exec.quality.noCounted')
            : `${t('exec.reporting.casesInRate', { n: agg.total })}${agg.pairedStreams > 0 ? ` · ${t('exec.quality.likeForLikeAcross', { n: agg.pairedStreams })}` : ''}`}
        </div>
      </div>

      {/* Execution reliability */}
      <div className="compact-strip__cell">
        <span className="label">{t('signal.execution.title')}</span>
        <div className="compact-strip__metric">
          {c.total === 0 || signals.withLatestRun === 0 || overdueOnlyExec ? (
            <strong className="num compact-strip__val muted">—</strong>
          ) : (
            <strong className="num compact-strip__val">
              {t('exec.xOfY', { x: executionProblems, y: signals.withLatestRun })}
            </strong>
          )}
          <span className="compact-strip__unit">
            {c.total === 0
              ? t('exec.noStreamsInScope')
              : signals.withLatestRun === 0
                ? hasUnavailable
                  ? t('exec.execution.unknownUnavailable')
                  : t('exec.execution.noCompletedRuns')
                : overdueOnlyExec
                  ? t('comparison.execNotCurrent')
                  : t('exec.execution.latestProblems')}
          </span>
        </div>
        <div className="compact-strip__sub">
          {executionProblems > 0 ? (
            <button
              type="button"
              className="text-button compact-strip__inline-btn"
              onClick={() => onFilter(execTarget)}
            >
              {t('exec.execution.showProblems')}
            </button>
          ) : (
            <span>{t('exec.execution.noneReported')}</span>
          )}
        </div>
      </div>

      {/* Project health & Action brief return */}
      <div className="compact-strip__cell compact-strip__cell--action">
        <div className="compact-strip__health">
          <span className="label">{t('exec.health.label')}</span>
          <div className="compact-strip__metric">
            <strong className={`num compact-strip__val${projects.length === 0 ? ' muted' : ''}`}>
              {projects.length === 0 ? '—' : t('exec.xOfY', { x: counts.byStatus.attention, y: projects.length })}
            </strong>
            <span className="compact-strip__unit">
              {projects.length === 0 ? t('exec.health.noProjectsInScope') : t('exec.health.needAction')}
            </span>
          </div>
          {onOpen && attentionProjects.length > 0 && (
            <div className="compact-strip__sub">
              {attentionProjects.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  id={`mrow-${p.key}`}
                  className={`compact-gap-chip${selected === p.project ? ' is-on' : ''}`}
                  aria-haspopup="dialog"
                  aria-expanded={selected === p.project}
                  title={`${p.project} · ${t('mgmt.projectDetails')}`}
                  onClick={() => onOpen(p.project)}
                >
                  <span>{p.project}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className="btn btn--sm compact-strip__brief-btn"
          data-testid="switch-to-action-brief"
          onClick={onSwitchProjects}
        >
          ← {t('pf.cmp.backToBrief')}
        </button>
      </div>
    </section>
  );
}
