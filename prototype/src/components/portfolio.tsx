import { Fragment, useState, type ReactNode } from 'react';
import type { PortfolioSnapshot } from '../domain/types';
import {
  EXCLUSIONS,
  EXECUTION_FILTERS,
  coverageExplain,
  coverageLabel,
  coverageOf,
  coverageShort,
  displayState,
  stateLabel,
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
import { formatRate, formatSignedPp } from '../domain/format';
import { type Filters } from '../state/route';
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
                    <div className="pc__pips" aria-hidden="true">
                      {p.ranked.map((s) => {
                        const b = coverageOf(s);
                        return (
                          <i
                            key={s.key}
                            className={`cov-pip cov-seg--${b}`}
                            title={`${s.config.name} ${s.config.environment}: ${t(coverageLabel(b))}`}
                          />
                        );
                      })}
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
                    <button
                      type="button"
                      className="text-button project-details-btn"
                      aria-haspopup="dialog"
                      aria-expanded={selected === p.project}
                      onClick={() => onOpen(p.project)}
                    >
                      {t('mgmt.projectDetails')}
                    </button>
                  </td>
                </tr>
                {isOpen && (() => {
                  const childAxisMaxPp = computeChangeAxisMaxPp(p.ranked);
                  return p.ranked.map((s) => (
                    <StreamTableRow
                      key={s.key}
                      s={s}
                      snapshot={snapshot}
                      now={now}
                      child
                      axisMaxPp={childAxisMaxPp}
                    />
                  ));
                })()}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
