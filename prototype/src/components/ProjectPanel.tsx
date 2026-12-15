/**
 * Contextual project detail (Focus & Context): Direction D Action & Evidence composition.
 * Non-modal push side panel on >=1400px, overlay 1100–1399px, modal sheet with focus trap <1100px.
 */
import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { PortfolioSnapshot, StreamSnapshot } from '../domain/types';
import { coverageLabel, displayState, signalsOf, stateLabel } from '../domain/portfolio';
import { projectStatusLabel, type ProjectSummary } from '../domain/projects';
import { formatAgeShort, formatRate, formatSignedPp, formatWhen } from '../domain/format';
import { launchUrl, projectLaunchesUrl } from '../data/rpLinks';
import { projectHref, streamHref } from '../state/route';
import {
  capturePortfolioReturnState,
  shouldCaptureNavigationClick,
  uninvestigatedFailuresTarget,
} from '../state/portfolioReturn';
import { t } from '../i18n/t';
import { evidenceFor, isIncompleteExecution } from './triage';
import { runningProgressText } from './overview';
import { ExternalLink, Icon, RunningDot, StateGlyph, StateLabel } from './primitives';

/** Concise risk/status summary shown inside a collapsed "Other streams" <summary> without expanding. */
export function compactStreamRisk(s: StreamSnapshot): string {
  const sig = signalsOf(s);
  const st = displayState(s);
  const l = s.latest;
  const stLabel = t(stateLabel(st));

  if (sig.reporting === 'unavailable') {
    return t('cx.compact.unavailable', { status: s.unavailable!.httpStatus });
  }
  if (sig.reporting === 'no-result' || !l) {
    return t('cx.compact.noResult');
  }
  if (sig.reporting === 'incomplete') {
    if (l.counts.total === 0) return t('cx.compact.noCases');
    return s.previous
      ? t('cx.compact.interruptedOf', { ran: l.counts.total, expected: s.previous.counts.total })
      : t('cx.compact.interrupted', { ran: l.counts.total });
  }
  if (sig.reporting === 'overdue') {
    const age = formatAgeShort(s.freshness.ageMinutes);
    const rate = !isIncompleteExecution(l) && l.passRate !== null ? formatRate(l.passRate) : '—';
    return l.counts.failed > 0
      ? t('cx.compact.overdueFailed', { age, rate, failed: l.counts.failed })
      : t('cx.compact.overdue', { age, rate });
  }
  // Counted stream
  if (sig.quality === 'failed-cases') {
    if (s.changePp !== null && s.changePp <= -0.25 && s.changeConfidence === 'normal') {
      return t('cx.compact.failedDrop', {
        state: stLabel,
        failed: l.counts.failed,
        total: l.counts.total,
        pp: formatSignedPp(s.changePp, 1),
      });
    }
    return t('cx.compact.failed', { state: stLabel, failed: l.counts.failed, total: l.counts.total });
  }
  if (sig.execution === 'setup-failure') {
    return t('cx.compact.setup', { state: stLabel, total: l.counts.total });
  }
  if (sig.quality === 'declined' && s.changePp !== null) {
    return t('cx.compact.declined', { state: stLabel, pp: formatSignedPp(s.changePp, 1) });
  }
  if (s.running) {
    return t('cx.compact.healthyRunning', { rate: formatRate(l.passRate) });
  }
  return t('cx.compact.healthy', { rate: formatRate(l.passRate) });
}

function StreamEvidenceBody({
  s,
  snapshot,
  now,
}: {
  s: StreamSnapshot;
  snapshot: PortfolioSnapshot;
  now: Date;
}) {
  const sig = signalsOf(s);
  const l = s.latest;
  const p = s.previous;
  const isCounted = sig.reporting === 'counted';
  const isUnavailable = sig.reporting === 'unavailable';
  const isOverdue = sig.reporting === 'overdue';
  const isIncomplete = sig.reporting === 'incomplete';
  const historical = isUnavailable || isOverdue;
  const matched = isCounted && Boolean(p) && s.changeConfidence === 'normal' && s.changePp !== null;
  const lowConf = isCounted && Boolean(p) && s.changeConfidence === 'low' && s.changePp !== null;
  const ev = evidenceFor(s, snapshot);
  const tiTarget = uninvestigatedFailuresTarget(s);
  const tiControlId = `portfolio-ti-panel-${s.config.id}`;
  const ovControlId = `portfolio-ov-panel-${s.config.id}`;
  const detailControlId = `portfolio-detail-panel-${s.key}`;
  const ovHref = projectHref(
    s.config.project,
    'overview',
    isIncomplete && l?.launchId
      ? { scope: `stream:${s.config.id}`, diag: String(l.launchId) }
      : { scope: `stream:${s.config.id}` },
  );
  const detailHref = streamHref(s.config.project, s.config.id);
  const rp = (id: number) => launchUrl(snapshot.rpBaseUrl, snapshot.rpVersion, s.config.project, id);

  // 3 signals (strictly DI-01, DI-03, DI-04)
  const qualityText = t(`cx.quality.${sig.quality}`);
  const execText = isUnavailable
    ? t('cx.execution.unknown')
    : sig.execution
      ? t(`cx.execution.${sig.execution}`)
      : isOverdue
        ? t('cx.execution.overdueNotCurrent')
        : !l
          ? t('cx.execution.noRun')
          : t('cx.execution.none');
  const reportingText = t(coverageLabel(sig.reporting));

  // Latest run display
  const latestLabel = isUnavailable || isOverdue
    ? t('detail.lastKnownRun')
    : isIncomplete
      ? t('cx.latestPartialLabel')
      : t('compare.latest');

  let latestMain: string;
  if (!l) {
    latestMain = t('coverage.no-result.label');
  } else if (isIncomplete || isIncompleteExecution(l)) {
    latestMain = t('coverage.incomplete.label');
  } else if (historical) {
    latestMain = t('comparison.lastKnownRate', { rate: formatRate(l.passRate) });
  } else {
    latestMain = formatRate(l.passRate);
  }

  let latestSub: string;
  if (!l) {
    latestSub = '—';
  } else if (isIncomplete || isIncompleteExecution(l)) {
    const partial =
      l.counts.total === 0
        ? t('impact.noCases')
        : p
          ? t('comparison.partialOf', { ran: l.counts.total, expected: p.counts.total })
          : t('comparison.partialRan', { ran: l.counts.total });
    latestSub = `#${l.launchId} · ${partial}`;
  } else {
    latestSub = `#${l.launchId} · ${t('cx.runCounts', { failed: l.counts.failed, total: l.counts.total })}`;
  }

  const runOpenLabel =
    ev.runId === null
      ? t(ev.buttonLabel)
      : ev.historical || ev.partial
        ? t(ev.buttonLabel)
        : t('link.openRunShort', { id: ev.runId });

  return (
    <div className="panel-evidence-body">
      <div className="panel-signals">
        <div>
          <span className="table-meta">{t('signal.quality.title')}</span>
          <b className={`cx-q--${sig.quality}`}>{qualityText}</b>
        </div>
        <div>
          <span className="table-meta">{t('signal.execution.title')}</span>
          <b className={sig.execution ? 'cx-e--issue' : isUnavailable || isOverdue ? 'muted' : undefined}>{execText}</b>
        </div>
        <div>
          <span className="table-meta">{t('signal.reporting.title')}</span>
          <b className={isCounted ? undefined : 'cx-r--gap'}>{reportingText}</b>
        </div>
      </div>

      {isUnavailable && s.unavailable?.lastGoodAt && (
        <p className="panel-note panel-note--historical">
          {t('cx.snapshotCaption', { when: formatWhen(s.unavailable.lastGoodAt, now) })}
        </p>
      )}
      {isOverdue && l?.finishedAt && (
        <p className="panel-note panel-note--historical">
          {t('cx.overdueCaption', { when: formatWhen(l.finishedAt, now) })}
        </p>
      )}

      <div className="panel-values">
        <div>
          <span className="panel-val-label">{latestLabel}</span>
          <strong className={`num${historical || isIncomplete || !l ? ' panel-val--muted' : ''}`}>{latestMain}</strong>
          <span className="panel-val-sub num">{latestSub}</span>
        </div>
        <div>
          <span className="panel-val-label">{matched ? t('compare.previous') : t('cx.prevReference')}</span>
          <strong className="num">{p ? formatRate(p.passRate) : '—'}</strong>
          <span className="panel-val-sub num">
            {p ? `#${p.launchId} · ${t('cx.runCounts', { failed: p.counts.failed, total: p.counts.total })}` : t('cx.noPriorMatched')}
          </span>
        </div>
      </div>

      <p className="panel-note">
        {matched ? (
          <>
            <b className={`num${s.changePp! < -0.05 ? ' negative' : s.changePp! > 0.05 ? ' positive' : ''}`}>
              {formatSignedPp(s.changePp!, 1)}
            </b>{' '}
            · {t('cx.trendLikeForLike')}
          </>
        ) : lowConf ? (
          <>
            <b className="num">≈ {formatSignedPp(s.changePp!, 1)}</b> · {t('cx.trendLowConf')}
          </>
        ) : isIncomplete ? (
          t('cx.trendNoneIncomplete')
        ) : isOverdue ? (
          t('cx.trendNoneOverdue')
        ) : isUnavailable ? (
          t('cx.trendNoneUnavailable')
        ) : (
          t('cx.trendNone')
        )}
      </p>

      {s.running && (
        <p className="panel-note panel-note--running">
          <RunningDot label={t('running.inProgress')} />
          <span>{t('cx.runningSnapshot', { id: s.running.launchId, progress: runningProgressText(s) })}</span>
        </p>
      )}

      <div className="panel-links">
        {tiTarget && (
          <a
            id={tiControlId}
            className="btn btn--primary btn--sm"
            href={tiTarget.href}
            data-testid={`investigate-ti-stream-${s.config.id}`}
            onClick={(e) => {
              if (!shouldCaptureNavigationClick(e)) return;
              capturePortfolioReturnState(tiTarget.project, tiControlId, undefined, {
                targetStreamId: s.config.id,
                targetHref: tiTarget.href,
              });
            }}
          >
            {t('pf.action.investigateTi', { n: tiTarget.count })}
          </a>
        )}
        {ev.runId !== null && (
          <ExternalLink className="run-link" href={ev.href} title={t(ev.caption)}>
            {runOpenLabel}
          </ExternalLink>
        )}
        {p && (
          <ExternalLink className="run-link" href={rp(p.launchId)} title={t('link.openLaunch', { id: p.launchId })}>
            {t('cx.priorRunLink', { id: p.launchId })}
          </ExternalLink>
        )}
        <a
          id={ovControlId}
          className="detail-link"
          href={ovHref}
          data-testid={`investigate-stream-${s.config.id}`}
          onClick={(e) => {
            if (!shouldCaptureNavigationClick(e)) return;
            capturePortfolioReturnState(s.config.project, ovControlId, undefined, {
              targetStreamId: s.config.id,
              targetHref: ovHref,
            });
          }}
        >
          {t('pj.nav.investigateStreamShort')}
        </a>
        <a
          id={detailControlId}
          className="detail-link"
          href={detailHref}
          onClick={(e) => {
            if (!shouldCaptureNavigationClick(e)) return;
            capturePortfolioReturnState(s.config.project, detailControlId, undefined, {
              targetStreamId: s.config.id,
              targetHref: detailHref,
            });
          }}
        >
          {t('cx.openFull')}
        </a>
      </div>
    </div>
  );
}

export function ProjectPanel({
  p,
  snapshot,
  now,
  modal,
  onClose,
  suppressInitialFocus = false,
}: {
  p: ProjectSummary;
  snapshot: PortfolioSnapshot;
  now: Date;
  modal: boolean;
  onClose: () => void;
  suppressInitialFocus?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const primary = p.primary?.stream ?? p.lead;
  const others = p.ranked.filter((s) => s !== primary);

  // Move focus into the panel whenever it opens or shows another project (unless returning focus to a specific control inside it).
  useEffect(() => {
    if (!suppressInitialFocus) {
      titleRef.current?.focus({ preventScroll: true });
    }
    ref.current?.scrollTo({ top: 0 });
  }, [p.project, suppressInitialFocus]);

  // Modal sheet only: keep Tab inside the dialog.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!modal || e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),summary,[tabindex="0"]')];
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && idx <= 0) {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (!e.shiftKey && idx === items.length - 1) {
      e.preventDefault();
      items[0].focus();
    }
  };

  return (
    <>
      {modal && <div className="cx-backdrop" onClick={onClose} aria-hidden="true" />}
      <aside
        ref={ref}
        className={`cx${modal ? ' cx--modal' : ''}`}
        role="dialog"
        aria-modal={modal}
        aria-labelledby="cx-title"
        onKeyDown={onKeyDown}
      >
        <header className="cx__head">
          <div className="cx__titles">
            <span className="label">{t('cx.eyebrow')}</span>
            <h2 id="cx-title" ref={titleRef} tabIndex={-1}>
              {p.project}
            </h2>
            <p className="cx__meta">
              {t('team.name', { team: p.team })} · {t(projectStatusLabel(p.status))} ·{' '}
              <span className="num">{t('cx.coverageSummary', { counted: p.current, total: p.total })}</span>
            </p>
          </div>
          <button
            type="button"
            className="btn btn--sm cx__close-btn"
            onClick={onClose}
            aria-label={t('cx.close')}
            title={t('cx.close')}
          >
            <span>{t('cx.closeBtn')}</span>
            <Icon name="close" size={13} />
          </button>
        </header>

        <div className="cx__body">
          <article className="panel-recommendation">
            <p className="label">{p.action ? t('cx.recommendedFollowUp') : t('cx.projectEvidence')}</p>
            <h3>{p.action ? t(p.action) : t('action.none')}</h3>
            <p className="panel-team-line">
              {t('cx.teamLabel')}
              <strong>{t('team.name', { team: p.team })}</strong>
            </p>

            <div className="panel-primary-head">
              <span className="panel-primary-eyebrow">{t('cx.primaryStreamLabel')}</span>
              <div className="panel-primary-stream">
                <span className="panel-stream-title">
                  {primary.config.name} <span className="env">{primary.config.environment}</span>
                </span>
                <StateLabel state={displayState(primary)} />
              </div>
            </div>

            <StreamEvidenceBody s={primary} snapshot={snapshot} now={now} />
          </article>

          {others.length > 0 && (
            <section className="panel-others" aria-labelledby="cx-other-streams">
              <h3 id="cx-other-streams" className="panel-section">
                {t('cx.otherStreams')} ({others.length})
              </h3>
              {others.map((s) => {
                const st = displayState(s);
                const riskText = compactStreamRisk(s);
                return (
                  <details key={s.key} className={`panel-stream panel-stream--${st.toLowerCase()}`}>
                    <summary className="panel-stream__summary">
                      <span className="panel-stream__left">
                        <StateGlyph state={st} size={10} />
                        <span className="panel-stream__name">{s.config.name}</span>
                        <span className="env">{s.config.environment}</span>
                      </span>
                      <span className={`panel-stream__risk panel-stream__risk--${st.toLowerCase()} num`}>
                        {riskText}
                      </span>
                      <Icon name="chevron" size={13} className="panel-stream__chev" />
                    </summary>
                    <div className="panel-stream__content">
                      <StreamEvidenceBody s={s} snapshot={snapshot} now={now} />
                    </div>
                  </details>
                );
              })}
            </section>
          )}
        </div>

        <footer className="cx__foot">
          <div className="cx__foot-links">
            {(() => {
              const primarySig = signalsOf(primary);
              const primaryTi = uninvestigatedFailuresTarget(primary);
              const primaryParams: Record<string, string> = { scope: `stream:${primary.config.id}` };
              if (primarySig.reporting === 'incomplete' && primary.latest?.launchId) {
                primaryParams.diag = String(primary.latest.launchId);
              }
              const primaryOverviewHref = projectHref(p.project, 'overview', primaryParams);
              const projectWideHref = projectHref(p.project, 'overview');
              return (
                <>
                  {primaryTi && (
                    <a
                      id="panel-foot-investigate-ti"
                      className="run-link run-link--primary"
                      href={primaryTi.href}
                      data-testid="panel-investigate-ti"
                      onClick={(e) => {
                        if (!shouldCaptureNavigationClick(e)) return;
                        capturePortfolioReturnState(primaryTi.project, 'panel-foot-investigate-ti', undefined, {
                          targetStreamId: primaryTi.streamId,
                          targetHref: primaryTi.href,
                        });
                      }}
                    >
                      {t('pf.action.investigateTi', { n: primaryTi.count })}
                    </a>
                  )}
                  <a
                    id="panel-investigate-primary-stream"
                    className={primaryTi ? 'run-link' : 'run-link run-link--primary'}
                    href={primaryOverviewHref}
                    data-testid="panel-investigate-primary-stream"
                    onClick={(e) => {
                      if (!shouldCaptureNavigationClick(e)) return;
                      capturePortfolioReturnState(p.project, 'panel-investigate-primary-stream', undefined, {
                        targetStreamId: primary.config.id,
                        targetHref: primaryOverviewHref,
                      });
                    }}
                  >
                    {t('pj.nav.investigateStream', {
                      stream: primary.config.name,
                      env: primary.config.environment,
                    })}
                  </a>
                  <a
                    id="panel-open-project-wide"
                    className="run-link"
                    href={projectWideHref}
                    data-testid="panel-open-project-wide"
                    onClick={(e) => {
                      if (!shouldCaptureNavigationClick(e)) return;
                      capturePortfolioReturnState(p.project, 'panel-open-project-wide', undefined, {
                        targetHref: projectWideHref,
                      });
                    }}
                  >
                    {t('pj.nav.openProjectIntelligence')}
                  </a>
                </>
              );
            })()}
            <ExternalLink className="run-link" href={projectLaunchesUrl(snapshot.rpBaseUrl, snapshot.rpVersion, p.project)}>
              {t('link.allLaunchesOf', { project: p.project })}
            </ExternalLink>
          </div>
          <span className="cx__hint" aria-hidden="true">
            {t('cx.escHint')}
          </span>
        </footer>
      </aside>
    </>
  );
}
