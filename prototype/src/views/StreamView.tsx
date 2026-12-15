import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react';
import type { DefectGroup, Execution, PortfolioSnapshot, Reason, StreamSnapshot } from '../domain/types';
import { compareStreams, displayState, headlineReason, signalsOf, stateDescription, stateLabel, type DisplayState } from '../domain/portfolio';
import { evidenceFor, isCompletedQualified, isIncompleteExecution } from '../components/triage';
import {
  formatAgeShort,
  formatAgo,
  formatBusinessDate,
  formatDay,
  formatDurationMinutes,
  formatFull,
  formatInt,
  formatRate,
  formatRunDuration,
  formatSignedPp,
  formatTime,
  formatWhen,
} from '../domain/format';
import { dur } from '../domain/messages';
import { launchUrl, projectLaunchesUrl } from '../data/rpLinks';
import { navigate, projectHref, streamHref } from '../state/route';
import {
  armPortfolioReturnRestore,
  bindCurrentRoutePortfolioReturn,
  getActivePortfolioReturn,
  propagatePortfolioReturnNavigation,
  shouldCaptureNavigationClick,
} from '../state/portfolioReturn';
import { t } from '../i18n/t';
import { statusWord } from '../components/overview';
import { Delta, ExternalLink, Icon, RunningDot, StateGlyph, deltaTone } from '../components/primitives';

function statusTone(e: Execution): 'passed' | 'failed' | 'interrupted' | 'warn' {
  if (e.status === 'INTERRUPTED' || e.status === 'STOPPED' || e.status === 'CANCELLED') return 'interrupted';
  if (e.status === 'FAILED') return e.counts.failed ? 'failed' : 'warn';
  return 'passed';
}

export function StreamView({
  snapshot,
  project,
  streamId,
  params,
  now,
  backHref,
  onRetry,
  retrying,
}: {
  snapshot: PortfolioSnapshot;
  project: string;
  streamId: string | null;
  params: URLSearchParams;
  now: Date;
  backHref: string;
  onRetry: (project: string) => void;
  retrying: boolean;
}) {
  const projectStreams = useMemo(
    () => snapshot.streams.filter((s) => s.config.project === project).sort(compareStreams('priority')),
    [snapshot, project],
  );
  const s = projectStreams.find((x) => x.config.id === streamId) ?? null;
  const activeReturn = getActivePortfolioReturn({ project });
  const effectiveBackHref = activeReturn ? activeReturn.hash : backHref;
  const activeReturnNavId = activeReturn?.navId ?? null;

  useEffect(() => {
    bindCurrentRoutePortfolioReturn(window.location.hash, project);
  }, [project, streamId]);

  useEffect(() => {
    if (!s && projectStreams[0]) navigate(streamHref(project, projectStreams[0].config.id), true);
  }, [s, projectStreams, project]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (e.key === 'Escape' && !t?.closest('input,select,textarea,.fmenu__pop')) {
        const targetHref = activeReturnNavId
          ? armPortfolioReturnRestore({ navId: activeReturnNavId, project })
          : effectiveBackHref;
        navigate(targetHref);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [effectiveBackHref, activeReturnNavId, project]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [project, streamId]);

  if (!projectStreams.length) {
    // Same response for "does not exist" and "not authorized": no existence oracle.
    return (
      <main className="page page--detail" id="main">
        <div className="notfound">
          <h1>{t('detail.notFound.title')}</h1>
          <p>{t('detail.notFound.body')}</p>
          <a
            className="btn"
            href={effectiveBackHref}
            onClick={(e) => {
              if (!shouldCaptureNavigationClick(e)) return;
              if (activeReturnNavId) armPortfolioReturnRestore({ navId: activeReturnNavId, project });
            }}
          >
            {t('nav.backToOverview')}
          </a>
        </div>
      </main>
    );
  }
  if (!s) return null;

  // Streams without a qualified run show their excluded launches by default: they are the only evidence there is.
  const exParam = params.get('excluded');
  const showExcluded = exParam === '1' || (!s.latest && exParam !== '0');
  const selectedId = params.get('run') ? Number(params.get('run')) : null;
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    v === null ? p.delete(k) : p.set(k, v);
    const q = p.toString();
    navigate(`${streamHref(project, s.config.id)}${q ? `?${q}` : ''}`, true);
  };
  const select = (id: number | null) => setParam('run', id === null ? null : String(id));

  const rp = (id: number) => launchUrl(snapshot.rpBaseUrl, snapshot.rpVersion, s.config.project, id);
  const unavailable = s.availability === 'unavailable';
  const overdue = s.availability === 'ok' && s.freshness.state === 'stale';
  const st = displayState(s);
  const ev = evidenceFor(s, snapshot);
  const investigateHref = projectHref(
    s.config.project,
    'overview',
    signalsOf(s).reporting === 'incomplete' && s.latest?.launchId
      ? { scope: `stream:${s.config.id}`, diag: String(s.latest.launchId) }
      : { scope: `stream:${s.config.id}` },
  );

  return (
    <main className={`page page--detail${unavailable ? ' is-unavailable' : ''}${overdue ? ' is-overdue' : ''}`} id="main" tabIndex={-1}>
      <nav className="crumbs" aria-label={t('nav.breadcrumb')}>
        <a
          href={effectiveBackHref}
          className="crumbs__back"
          onClick={(e) => {
            if (!shouldCaptureNavigationClick(e)) return;
            if (activeReturnNavId) armPortfolioReturnRestore({ navId: activeReturnNavId, project });
          }}
        >
          <Icon name="back" size={14} /> {t('toolbar.title')}
        </a>
        <span aria-hidden="true">/</span>
        <span>{s.config.project}</span>
        <span aria-hidden="true">/</span>
        <span aria-current="page">
          {s.config.name} {s.config.environment}
        </span>
      </nav>

      <header className={`dhead dhead--${st.toLowerCase()}`}>
        <div className="dhead__text">
          <p className="dhead__eyebrow">
            {s.config.project} · {t('team.name', { team: s.config.team })}
          </p>
          <h1 className="dhead__title">
            {s.config.name} <span className="env env--lg">{s.config.environment}</span>
          </h1>
          {s.config.description && <p className="dhead__desc">{s.config.description}</p>}
        </div>
        <div className="dhead__side">
          <div className={`state-badge state-badge--${st.toLowerCase()}`} title={t(stateDescription(st))}>
            <StateGlyph state={st} size={14} />
            <span>{t(stateLabel(st))}</span>
          </div>
          <div className="dhead__actions">
            <ExternalLink className={`btn btn--primary${ev.historical ? ' btn--historical' : ''}`} href={ev.href}>
              {t(ev.buttonLabel)}
            </ExternalLink>
            <a
              className="btn"
              href={investigateHref}
              data-testid="streamview-investigate-link"
              onClick={(e) => {
                if (!shouldCaptureNavigationClick(e)) return;
                propagatePortfolioReturnNavigation(investigateHref, {
                  navId: activeReturnNavId,
                  project: s.config.project,
                });
              }}
            >
              {t('pj.nav.investigateStream', { stream: s.config.name, env: s.config.environment })}
            </a>
            {ev.runId !== null && (
              <ExternalLink className="btn" href={projectLaunchesUrl(snapshot.rpBaseUrl, snapshot.rpVersion, s.config.project)}>
                {t('detail.allLaunches')}
              </ExternalLink>
            )}
          </div>
          <p className={`dhead__evidence${ev.historical ? ' dhead__evidence--historical' : ''}`}>{t(ev.caption)}</p>
        </div>
      </header>

      {projectStreams.length > 1 && (
        <nav className="stabs" aria-label={t('detail.streamsIn', { project: s.config.project })}>
          {projectStreams.map((x) => {
            const tabHref = streamHref(project, x.config.id);
            return (
              <a
                key={x.key}
                href={tabHref}
                className={`stab${x.key === s.key ? ' is-on' : ''}`}
                aria-current={x.key === s.key ? 'page' : undefined}
                onClick={(e) => {
                  if (!shouldCaptureNavigationClick(e)) return;
                  propagatePortfolioReturnNavigation(tabHref, {
                    navId: activeReturnNavId,
                    project,
                  });
                }}
              >
                <StateGlyph state={displayState(x)} size={10} />
                {x.config.name} <span className="env">{x.config.environment}</span>
              </a>
            );
          })}
        </nav>
      )}

      {unavailable && (
        <div className="banner banner--unavailable" role="status">
          <div className="banner__text">
            <strong>{t('outage.title', { project: s.config.project })}</strong>{' '}
            {t('outage.detail', {
              status: s.unavailable!.httpStatus,
              since: formatTime(s.unavailable!.since),
              duration: formatDurationMinutes((now.getTime() - s.unavailable!.since.getTime()) / 60000),
              attempt: formatAgo(s.unavailable!.lastAttemptAt, now),
            })}
            <br />
            {s.latest ? (
              <>
                <strong>{t('outage.snapshot', { when: formatWhen(s.unavailable!.lastGoodAt, now), ago: formatAgo(s.unavailable!.lastGoodAt, now) })}</strong>{' '}
                {t('outage.snapshotState', { state: s.lastKnownHealth ? t(stateLabel(s.lastKnownHealth)) : '—' })}
              </>
            ) : (
              t('outage.noSnapshot')
            )}
          </div>
          <button type="button" className="btn" onClick={() => onRetry(s.config.project)} disabled={retrying}>
            <Icon name="refresh" size={14} className={retrying ? 'spin' : undefined} /> {retrying ? t('outage.retrying') : t('outage.retry')}
          </button>
        </div>
      )}

      <div className="dgrid">
        <section className="panel why" aria-labelledby="why-title">
          <h2 id="why-title" className="panel__title">
            {t('detail.why', { state: t(stateLabel(st)) })}
          </h2>
          <ul className="reasons">
            {s.health.reasons.map((r, i) => (
              <ReasonItem key={i} r={r} gap={s.availability === "unavailable" ? "Unavailable" : "NoResult"} />
            ))}
          </ul>
          <dl className="schedule">
            <div>
              <dt>{unavailable ? t('detail.lastKnownRun') : t('detail.lastRun')}</dt>
              <dd>{s.latest ? formatAgo(s.latest.finishedAt, now) : t('detail.noneYet')}</dd>
            </div>
            <div>
              <dt>{t('detail.expected')}</dt>
              <dd>{t('detail.cadence', { cadence: dur(s.config.cadenceMinutes), grace: dur(s.config.graceMinutes) })}</dd>
            </div>
            {s.latest?.finishedAt && (
              <div>
                <dt>{s.freshness.state === 'stale' ? t('detail.overdueSince') : t('detail.nextDue')}</dt>
                <dd className={s.freshness.state === 'stale' ? 'tone-stale' : undefined}>
                  {formatWhen(new Date(s.latest.finishedAt.getTime() + (s.config.cadenceMinutes + s.config.graceMinutes) * 60000), now)}
                </dd>
              </div>
            )}
          </dl>
        </section>

        {s.running && <RunningPanel s={s} now={now} collectedAt={snapshot.collectedAt} href={rp(s.running.launchId)} />}

        {s.latest ? (
          <Comparison s={s} now={now} rp={rp} />
        ) : (
          <section className="panel empty-state">
            <h2 className="panel__title">{t('detail.empty.title')}</h2>
            <p>
              {t('detail.empty.expects')}{' '}
              {Object.entries(s.config.match).map(([k, v]) => (
                <code key={k}>
                  {k}={v}
                </code>
              ))}{' '}
              {t('detail.empty.runTypes', { types: s.config.excludeRunTypes.join(t('list.sep')) })}{' '}
              {s.excluded.length ? t('detail.empty.excluded', { n: s.excluded.length }) : t('detail.empty.none')}
            </p>
          </section>
        )}

        {(s.history.length > 1 || s.excluded.length > 0) && (
          <HistorySection
            s={s}
            now={now}
            collectedAt={snapshot.collectedAt}
            selectedId={selectedId}
            onSelect={select}
            showExcluded={showExcluded}
            onToggleExcluded={() => setParam('excluded', showExcluded ? (s.latest ? null : '0') : '1')}
          />
        )}

        {s.latest && s.latest.counts.failed > 0 && <FailureComposition s={s} rp={rp} />}

        {(s.history.length > 0 || s.excluded.length > 0) && (
          <Ledger s={s} now={now} selectedId={selectedId} onSelect={select} showExcluded={showExcluded} rp={rp} />
        )}

        <Provenance s={s} snapshot={snapshot} />
      </div>
    </main>
  );
}

/** Labels a panel whose figures come from the last good snapshot (outage) or an overdue run (DI-04). */
function HistoricalTag({ s }: { s: StreamSnapshot }) {
  if (s.availability === 'unavailable' && s.unavailable?.lastGoodAt) {
    return <span className="hist-tag">{t('detail.snapshotFrom', { time: formatTime(s.unavailable.lastGoodAt) })}</span>;
  }
  if (s.availability === 'ok' && s.freshness.state === 'stale') {
    return <span className="hist-tag hist-tag--overdue">{t('detail.overdueTag', { age: formatAgeShort(s.freshness.ageMinutes) })}</span>;
  }
  return null;
}

function ReasonItem({ r, gap }: { r: Reason; gap: DisplayState }) {
  const map: Record<string, DisplayState | null> = {
    Critical: 'Critical',
    Attention: 'Attention',
    Stale: 'Stale',
    Unknown: gap,
    ok: 'Healthy',
    info: null,
  };
  const st = map[r.severity];
  return (
    <li className={`reason reason--${r.severity.toLowerCase()}`}>
      {st ? <StateGlyph state={st} /> : <Icon name="info" size={13} />}
      <span>{t(r.msg)}</span>
    </li>
  );
}

/** DI-05: explicitly names snapshot observation time and manual Refresh so it never implies live auto-polling. */
function RunningPanel({ s, now, collectedAt, href }: { s: StreamSnapshot; now: Date; collectedAt: Date; href: string }) {
  const r = s.running!;
  const pct = r.expected ? Math.min(r.executed / r.expected, 1) : null;
  const snapTime = formatTime(collectedAt);
  return (
    <section className="panel running" aria-label={t('running.inProgress')}>
      <div className="running__head">
        <RunningDot />
        <strong>{t('running.titleSnapshot', { id: r.launchId, time: snapTime })}</strong>
        <span className="muted">{t('running.started', { ago: formatAgo(r.startedAt, now) })}</span>
        <ExternalLink className="link" href={href}>
          {t('running.watch')}
        </ExternalLink>
      </div>
      <div className="running__bar" aria-hidden="true">
        <span style={{ width: `${(pct ?? 0.5) * 100}%` }} className={pct === null ? 'is-indeterminate' : undefined} />
      </div>
      <p className="running__meta num">
        {t('running.observedAt', { time: snapTime })}
        {' · '}
        {r.expected
          ? t('running.progressOf', { executed: r.executed, expected: r.expected, pct: Math.round((pct ?? 0) * 100) })
          : t('running.progress', { executed: r.executed })}
        {' · '}
        {r.failed ? t('running.failedSoFar', { n: r.failed }) : t('running.noFailures')} {t('running.notCounted')}{' '}
        {t('running.refreshHint')}
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ comparison

function RunCard({
  e,
  label,
  now,
  rp,
  muted,
  badge,
  overdueNote,
}: {
  e: Execution;
  label: string;
  now: Date;
  rp: (id: number) => string;
  muted?: boolean;
  badge?: string;
  overdueNote?: string;
}) {
  const c = e.counts;
  const tone = statusTone(e);
  const incomplete = isIncompleteExecution(e);
  return (
    <div className={`runcard${muted ? ' runcard--muted' : ''}`}>
      <div className="runcard__label-row">
        <span className="runcard__label">{label}</span>
        {badge && <span className="hist-tag hist-tag--overdue">{badge}</span>}
      </div>
      <div className="runcard__hero">
        {incomplete ? (
          <span
            className="runcard__rate runcard__rate--partial"
            title={t('rate.partialTitle', { rate: formatRate(e.passRate), n: c.total })}
          >
            {t('rate.partial')}
          </span>
        ) : (
          <span className="runcard__rate num">{formatRate(e.passRate, 2)}</span>
        )}
        <span className={`status-word status-word--${tone}`}>{statusWord(e.status)}</span>
      </div>
      {overdueNote && <p className="runcard__overdue-note">{overdueNote}</p>}
      <dl className="counts">
        <div>
          <dt>{t('counts.passed')}</dt>
          <dd className="num">{formatInt(c.passed)}</dd>
        </div>
        <div className={c.failed ? 'is-bad' : ''}>
          <dt>{t('counts.failed')}</dt>
          <dd className="num">{formatInt(c.failed)}</dd>
        </div>
        <div>
          <dt>{t('counts.skipped')}</dt>
          <dd className="num">{formatInt(c.skipped)}</dd>
        </div>
        <div>
          <dt>{t('counts.total')}</dt>
          <dd className="num">{formatInt(c.total)}</dd>
        </div>
      </dl>
      <dl className="runmeta">
        <div>
          <dt>{t('run.finished')}</dt>
          <dd title={formatFull(e.finishedAt)}>
            {formatWhen(e.finishedAt, now)} <span className="muted">({formatAgo(e.finishedAt, now)})</span>
          </dd>
        </div>
        {e.businessDate && (
          <div>
            <dt>{t('run.businessDate')}</dt>
            <dd>
              {formatBusinessDate(e.businessDate)}
              {e.cycleId && <span className="muted"> · {e.cycleId}</span>}
            </dd>
          </div>
        )}
        <div>
          <dt>{t('run.duration')}</dt>
          <dd>{formatRunDuration(e.startedAt, e.finishedAt)}</dd>
        </div>
        <div>
          <dt>{t('run.launch')}</dt>
          <dd>
            <ExternalLink className="link mono" href={rp(e.launchId)} title={t('link.openLaunch', { id: e.launchId })}>
              #{e.launchId}
            </ExternalLink>
            {(e.hasRetries || e.rerun) && (
              <span className="muted">
                {' · '}
                {t(e.hasRetries && e.rerun ? 'run.attempts.both' : e.hasRetries ? 'run.attempts.retries' : 'run.attempts.rerun')}
              </span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function Comparison({ s, now, rp }: { s: StreamSnapshot; now: Date; rp: (id: number) => string }) {
  const cur = s.latest!;
  const prev = s.previous;
  const unavailable = s.availability === 'unavailable';
  const overdue = s.availability === 'ok' && s.freshness.state === 'stale';
  const incomplete = isIncompleteExecution(cur);
  const failedDelta = prev ? cur.counts.failed - prev.counts.failed : null;
  const scopeDelta = prev ? cur.counts.total - prev.counts.total : null;
  const latestLabel = unavailable
    ? t('compare.lastKnown', { time: formatTime(s.unavailable!.lastGoodAt) })
    : overdue
      ? t('compare.overdueLatest')
      : incomplete
        ? t('compare.partialLatest')
        : t('compare.latest');
  const overdueAge = overdue ? formatAgeShort(s.freshness.ageMinutes) : '';

  return (
    <section className="panel compare" aria-label={t('compare.aria')}>
      <RunCard
        e={cur}
        label={latestLabel}
        now={now}
        rp={rp}
        muted={overdue || unavailable}
        badge={overdue ? t('detail.overdueTag', { age: overdueAge }) : undefined}
        overdueNote={overdue ? t('compare.overdueNote', { age: overdueAge }) : undefined}
      />
      <div className={`compare__delta compare__delta--${overdue || incomplete ? 'none' : deltaTone(s.changePp, s.config.attentionDropPp)}`}>
        <span className="compare__delta-label">{t('col.change')}</span>
        {overdue ? (
          <>
            <span className="compare__none">{t('delta.noTrend')}</span>
            <span className="compare__note">{t('cx.trendNoneOverdue')}</span>
          </>
        ) : s.changePp !== null && !incomplete ? (
          <>
            <Delta s={s} size="lg" showLastGood />
            <span className="compare__note">
              {failedDelta !== null && failedDelta !== 0 && (
                <>
                  {t('compare.failedDelta', { sign: failedDelta > 0 ? '+' : '−', n: Math.abs(failedDelta) })}
                  <br />
                </>
              )}
              {s.changeConfidence === 'low' ? (
                <span className="tone-attention">
                  {t('compare.scopeChanged', {
                    from: prev!.counts.total,
                    to: cur.counts.total,
                    pct: `${scopeDelta! > 0 ? '+' : ''}${Math.round((scopeDelta! / prev!.counts.total) * 100)}`,
                  })}
                </span>
              ) : (
                <>{t('compare.sameScope', { n: cur.counts.total })}</>
              )}
            </span>
          </>
        ) : (
          <>
            <span className="compare__none">{prev ? t('delta.noTrend') : t('delta.noBaseline')}</span>
            <span className="compare__note">{prev ? t('compare.noTrendNote') : t('compare.noBaselineNote')}</span>
          </>
        )}
      </div>
      {prev ? (
        <RunCard e={prev} label={t('compare.previous')} now={now} rp={rp} muted />
      ) : (
        <div className="runcard runcard--empty">
          <div className="runcard__label">{t('compare.previous')}</div>
          <p>{t('detail.noneYet')}</p>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ history chart

function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(720);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measure synchronously before first paint (no 720 px flash), then follow resizes.
    setW(Math.max(280, Math.floor(el.clientWidth)));
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

interface Pt {
  e: Execution;
  x: number;
  y: number;
  kind: 'pass' | 'fail' | 'warn' | 'interrupted' | 'excluded';
}

function HistorySection({
  s,
  now,
  collectedAt,
  selectedId,
  onSelect,
  showExcluded,
  onToggleExcluded,
}: {
  s: StreamSnapshot;
  now: Date;
  collectedAt: Date;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  showExcluded: boolean;
  onToggleExcluded: () => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<Pt | null>(null);
  const height = 232;
  const m = { t: 18, r: 18, b: 30, l: 46 };
  const runs = [...s.history].reverse();
  // DI-03: only completed qualified runs (PASSED/FAILED with total > 0) connect into the pass-rate trend polyline.
  const completedRuns = runs.filter(isCompletedQualified);
  const ex = showExcluded ? s.excluded.filter((e) => e.finishedAt && e.passRate !== null) : [];
  const times = [...runs, ...ex].map((e) => e.finishedAt!.getTime());
  if (s.running) times.push(collectedAt.getTime());
  const nothingToPlot = runs.length === 0 && ex.length === 0;
  if (nothingToPlot) times.push(collectedAt.getTime() - 86_400_000, collectedAt.getTime());
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const span = Math.max(t1 - t0, 3600_000);
  const xs = (t: number) => m.l + ((t - t0) / span) * (width - m.l - m.r);
  const scaleRates = [...runs.filter((e) => e.counts.total > 0 && e.passRate !== null), ...ex].map((e) => e.passRate!);
  const thr = s.config.criticalPassRate;
  const rawLo = Math.min(...(scaleRates.length ? scaleRates : [thr]), thr) - 0.02;
  // Round ticks (85/90/95/100 %, 60/70/…) with at most five gridlines.
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((st) => (1 - Math.floor(rawLo / st) * st) / st <= 5) ?? 0.25;
  const lo = Math.max(0, Math.round(Math.floor(rawLo / step) * step * 100) / 100);
  const ys = (v: number) => m.t + (1 - (v - lo) / (1 - lo)) * (height - m.t - m.b);
  const yTicks = Array.from({ length: Math.round((1 - lo) / step) + 1 }, (_, i) => Math.round((lo + step * i) * 100) / 100);

  const pts: Pt[] = [
    ...runs.map((e) => {
      const incomplete = isIncompleteExecution(e);
      const kind: Pt['kind'] = incomplete
        ? 'interrupted'
        : statusTone(e) === 'passed'
          ? 'pass'
          : statusTone(e) === 'failed'
            ? 'fail'
            : 'warn';
      const yPos = incomplete && (e.passRate === null || e.counts.total === 0) ? height - m.b - 6 : ys(e.passRate ?? lo);
      return { e, x: xs(e.finishedAt!.getTime()), y: yPos, kind };
    }),
    ...ex.map((e) => ({ e, x: xs(e.finishedAt!.getTime()), y: ys(e.passRate ?? lo), kind: 'excluded' as const })),
  ];
  // DI-03: trend polyline strictly connects completed qualified runs only; interrupted/0-case runs remain unlinked.
  const line = completedRuns
    .map((e, i) => `${i ? 'L' : 'M'}${xs(e.finishedAt!.getTime()).toFixed(1)},${ys(e.passRate!).toFixed(1)}`)
    .join(' ');
  // Ticks on calendar boundaries: local midnights for multi-day spans, whole hours otherwise.
  const maxTicks = Math.max(2, Math.min(7, Math.floor((width - m.l - m.r) / 110)));
  const DAY = 86_400_000;
  const HOUR = 3_600_000;
  const byDay = span >= 2 * DAY;
  const unit = byDay ? DAY : HOUR;
  const stepUnits = Math.max(1, Math.ceil(span / unit / maxTicks));
  const first = new Date(t0);
  byDay ? first.setHours(24, 0, 0, 0) : first.setMinutes(60, 0, 0);
  const xTicks: number[] = [];
  for (let v = first.getTime(); v <= t1; v += stepUnits * unit) xTicks.push(v);
  const tickLabel = (v: number) => (byDay ? formatDay(new Date(v)) : formatTime(new Date(v)));
  const runningX = s.running ? xs(collectedAt.getTime()) : null;
  const runningRate = s.running && s.running.executed ? (s.running.executed - s.running.failed) / s.running.executed : null;

  const onMove = (ev: React.MouseEvent<SVGSVGElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const mx = ev.clientX - rect.left;
    let best: Pt | null = null;
    let bd = Infinity;
    for (const p of pts) {
      const d = Math.abs(p.x - mx);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    setHover(bd < 28 ? best : null);
  };
  const ordered = runs.map((r) => r.launchId);
  const onKey = (e: RKeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = selectedId === null ? ordered.length : ordered.indexOf(selectedId);
    const next = e.key === 'ArrowLeft' ? Math.max(0, i - 1) : Math.min(ordered.length - 1, i + 1);
    onSelect(ordered[next] ?? null);
  };
  const sel = pts.find((p) => p.e.launchId === selectedId) ?? null;
  const tip = hover ?? sel;
  const failing = runs.filter((r) => r.status !== 'PASSED').length;

  return (
    <section className="panel history" aria-labelledby="history-title">
      <div className="panel__head">
        <div>
          <h2 id="history-title" className="panel__title">
            {t('history.title')} <HistoricalTag s={s} />
          </h2>
          <p className="panel__sub">
            {runs.length
              ? t('history.sub', { n: runs.length, failing, since: formatDay(new Date(t0)) })
              : ex.length
                ? t('history.noneWithExcluded', { n: ex.length })
                : t('history.none')}
          </p>
        </div>
        <div className="history__controls">
          <div className="chart-legend" aria-hidden="true">
            <span><i className="lg lg--pass" /> {t('status.PASSED')}</span>
            <span><i className="lg lg--fail" /> {t('status.FAILED')}</span>
            <span><i className="lg lg--interrupted" /> {t('history.interruptedUnlinked')}</span>
            {showExcluded && <span><i className="lg lg--excluded" /> {t('history.excluded')}</span>}
            <span><i className="lg lg--thr" /> {t('history.threshold', { rate: formatRate(thr, 0) })}</span>
          </div>
          {s.excluded.length > 0 && (
            <label className="toggle">
              <input type="checkbox" checked={showExcluded} onChange={onToggleExcluded} />
              <span className="toggle__track" aria-hidden="true" />
              {t('history.showExcluded', { n: s.excluded.length })}
            </label>
          )}
        </div>
      </div>
      <div className="chart" ref={ref}>
        {nothingToPlot && (
          <p className="chart__empty">
            {t('history.nothing')} {s.excluded.length ? t('history.nothingHint') : ''}
          </p>
        )}
        <svg
          width={width}
          height={height}
          role="img"
          tabIndex={0}
          aria-label={t('history.chartAria', { n: runs.length })}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
          onClick={() => hover && onSelect(hover.e.launchId === selectedId ? null : hover.e.launchId)}
          onKeyDown={onKey}
        >
          {yTicks.map((v) => (
            <g key={v} className="axis">
              <line x1={m.l} x2={width - m.r} y1={ys(v)} y2={ys(v)} className="grid" />
              <text x={m.l - 8} y={ys(v)} dy="0.32em" textAnchor="end">
                {formatRate(v, 0)}
              </text>
            </g>
          ))}
          {xTicks.map((v) => (
            <text key={v} x={xs(v)} y={height - 8} textAnchor="middle" className="axis axis--x">
              {tickLabel(v)}
            </text>
          ))}
          {thr > lo && <line x1={m.l} x2={width - m.r} y1={ys(thr)} y2={ys(thr)} className="threshold" />}
          {line && <path d={line} className="hline" />}
          {runningX !== null && (
            <g className="running-mark">
              <line x1={runningX} x2={runningX} y1={m.t} y2={height - m.b} />
              {runningRate !== null && <circle cx={runningX} cy={ys(Math.max(lo, runningRate))} r={5} />}
              <text x={runningX - 10} y={runningRate !== null && runningRate > 0.9 ? m.t + 18 : m.t + 4} textAnchor="end">
                {t('history.runningAtSnapshot')}
              </text>
            </g>
          )}
          {tip && <line x1={tip.x} x2={tip.x} y1={m.t} y2={height - m.b} className="guide" />}
          {pts.map((p) => {
            const isSel = p.e.launchId === selectedId;
            const isLat = p.e.launchId === s.latest?.launchId;
            if (p.kind === 'interrupted') {
              const r = isSel ? 6.5 : isLat ? 5.5 : 4.5;
              return (
                <g key={`${p.kind}-${p.e.launchId}`} className="pt-unlinked">
                  <line x1={p.x} x2={p.x} y1={p.y + r} y2={height - m.b} className="pt-unlinked__stem" />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={r}
                    className={`pt pt--interrupted${isSel ? ' is-selected' : ''}${isLat ? ' is-latest' : ''}`}
                  />
                </g>
              );
            }
            return (
              <circle
                key={`${p.kind}-${p.e.launchId}`}
                cx={p.x}
                cy={p.y}
                r={isSel ? 6.5 : isLat ? 5.5 : p.kind === 'pass' ? 3 : 4}
                className={`pt pt--${p.kind}${isSel ? ' is-selected' : ''}${isLat ? ' is-latest' : ''}`}
              />
            );
          })}
        </svg>
        {tip && (
          <div
            className="tooltip"
            style={{ left: Math.min(Math.max(tip.x, 110), width - 110), top: Math.max(tip.y - 14, 4) }}
            role="status"
          >
            <div className="tooltip__title">
              <span className="mono">#{tip.e.launchId}</span>
              {tip.kind === 'excluded' ? (
                <span className="tooltip__ex">{t('history.excludedWhy', { reason: tip.e.excludedReason ? t(tip.e.excludedReason) : '—' })}</span>
              ) : (
                <span className={`status-word status-word--${statusTone(tip.e)}`}>{statusWord(tip.e.status)}</span>
              )}
            </div>
            <div className="num">
              {tip.kind === 'interrupted'
                ? t('history.tipIncomplete', {
                    passed: tip.e.counts.passed,
                    failed: tip.e.counts.failed,
                    total: tip.e.counts.total,
                  })
                : t('history.tipCounts', { rate: formatRate(tip.e.passRate, 2), failed: tip.e.counts.failed, total: tip.e.counts.total })}
            </div>
            <div className="muted">
              {formatWhen(tip.e.finishedAt, now)}
              {tip.e.businessDate && ` · ${t('latest.bd', { date: formatBusinessDate(tip.e.businessDate) })}`}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ failure composition

/** ReportPortal defect type groups; labels follow ReportPortal's own terms in each language. */
const DEFECTS: DefectGroup[] = ['to_investigate', 'product_bug', 'automation_bug', 'system_issue', 'no_defect'];
const defectLabel = (k: DefectGroup) => t(`defect.${k}`);

function FailureComposition({ s, rp }: { s: StreamSnapshot; rp: (id: number) => string }) {
  const cur = s.latest!;
  const total = DEFECTS.reduce((n, d) => n + cur.defects[d], 0);
  const prev = s.previous;
  const prevTotal = prev ? DEFECTS.reduce((n, d) => n + prev.defects[d], 0) : 0;
  const ti = cur.defects.to_investigate;
  return (
    <section className="panel failures" aria-labelledby="fail-title">
      <div className="panel__head">
        <div>
          <h2 id="fail-title" className="panel__title">
            {s.availability === 'unavailable' ? t('failures.titleLastKnown') : t('failures.title')} <HistoricalTag s={s} />
          </h2>
          <p className="panel__sub">
            {t('failures.failedCases', { n: cur.counts.failed })} ·{' '}
            {ti ? (
              <span className="tone-attention">{t('failures.notInvestigated', { n: ti, pct: Math.round((ti / Math.max(total, 1)) * 100) })}</span>
            ) : (
              t('failures.allClassified')
            )}
          </p>
          <p className="panel__sub">{t('failures.note')}</p>
        </div>
        <ExternalLink className="btn" href={rp(cur.launchId)}>
          {t('failures.review', { id: cur.launchId })}
        </ExternalLink>
      </div>
      <div className="defects">
        <div className="defects__bar" role="img" aria-label={DEFECTS.map((d) => `${defectLabel(d)} ${cur.defects[d]}`).join(t('list.sep'))}>
          {DEFECTS.filter((d) => cur.defects[d]).map((d) => (
            <span key={d} className={`dseg dseg--${d}`} style={{ flexGrow: cur.defects[d] }} title={`${defectLabel(d)}: ${cur.defects[d]}`} />
          ))}
        </div>
        <ul className="defects__legend">
          {DEFECTS.map((d) => (
            <li key={d} className={cur.defects[d] ? '' : 'is-zero'} title={t(`defect.${d}.hint`)}>
              <i className={`dkey dkey--${d}`} />
              <span>{defectLabel(d)}</span>
              <span className="num">{cur.defects[d]}</span>
            </li>
          ))}
        </ul>
        {prev && prevTotal > 0 && (
          <p className="defects__prev muted">
            {t(prev.defects.to_investigate ? 'failures.previous' : 'failures.previousClassified', {
              id: prev.launchId,
              failed: prev.counts.failed,
              n: prev.defects.to_investigate,
            })}
          </p>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ ledger

function Ledger({
  s,
  now,
  selectedId,
  onSelect,
  showExcluded,
  rp,
}: {
  s: StreamSnapshot;
  now: Date;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  showExcluded: boolean;
  rp: (id: number) => string;
}) {
  const rows = [...s.history.map((e) => ({ e, excluded: false })), ...(showExcluded ? s.excluded.map((e) => ({ e, excluded: true })) : [])].sort(
    (a, b) => (b.e.finishedAt?.getTime() ?? 0) - (a.e.finishedAt?.getTime() ?? 0),
  );
  const [limit, setLimit] = useState(10);
  const hasBd = rows.some((r) => r.e.businessDate);
  const selRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (selectedId !== null) {
      const idx = rows.findIndex((r) => r.e.launchId === selectedId);
      if (idx >= limit) setLimit(idx + 1);
    }
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    selRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedId, limit]);

  const deltaFor = (e: Execution): number | null => {
    const i = s.history.indexOf(e);
    if (i < 0 || !isCompletedQualified(e)) return null;
    const prev = s.history.slice(i + 1).find((x) => isCompletedQualified(x) && x.scope === e.scope);
    return prev ? (e.passRate! - prev.passRate!) * 100 : null;
  };

  return (
    <section className="panel ledger" aria-labelledby="ledger-title">
      <div className="panel__head">
        <div>
          <h2 id="ledger-title" className="panel__title">
            {t('ledger.title')} <HistoricalTag s={s} />
          </h2>
          <p className="panel__sub">{showExcluded && s.excluded.length ? t('ledger.subWithExcluded') : t('ledger.sub')}</p>
        </div>
      </div>
      <div className="table-scroll">
        <table className="ltable">
          <thead>
            <tr>
              <th scope="col">{t('run.launch')}</th>
              <th scope="col">{t('run.finished')}</th>
              {hasBd && <th scope="col">{t('run.businessDate')}</th>}
              <th scope="col">{t('ledger.result')}</th>
              <th scope="col" className="ta-r">{t('counts.passed')}</th>
              <th scope="col" className="ta-r">{t('counts.failed')}</th>
              <th scope="col" className="ta-r">{t('counts.skipped')}</th>
              <th scope="col" className="ta-r">{t('col.passRate')}</th>
              <th scope="col" className="ta-r">{t('col.change')}</th>
              <th scope="col" className="ta-r">{t('run.duration')}</th>
              <th scope="col">
                <span className="visually-hidden">{t('ptable.col.open')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={11} className="ltable__empty">
                  {s.excluded.length ? t('ledger.emptyHidden') : t('ledger.empty')}
                </td>
              </tr>
            )}
            {rows.slice(0, limit).map(({ e, excluded }) => {
              const d = excluded ? null : deltaFor(e);
              const isSel = e.launchId === selectedId;
              return (
                <tr
                  key={`${excluded}-${e.launchId}`}
                  ref={isSel ? selRef : undefined}
                  className={`${excluded ? 'is-excluded' : ''}${isSel ? ' is-selected' : ''}${e.launchId === s.latest?.launchId ? ' is-latest' : ''}`}
                  onClick={() => onSelect(isSel ? null : e.launchId)}
                  tabIndex={0}
                  onKeyDown={(k) => (k.key === 'Enter' || k.key === ' ') && (k.preventDefault(), onSelect(isSel ? null : e.launchId))}
                  aria-selected={isSel}
                >
                  <td className="mono">
                    #{e.launchId}
                    {e.launchId === s.latest?.launchId && <span className="tag">{t('ledger.tag.latest')}</span>}
                    {e.launchId === s.previous?.launchId && <span className="tag tag--quiet">{t('ledger.tag.baseline')}</span>}
                  </td>
                  <td title={formatFull(e.finishedAt)}>{formatWhen(e.finishedAt, now)}</td>
                  {hasBd && <td>{e.businessDate ? `${formatBusinessDate(e.businessDate)}${e.cycleId ? ` · ${e.cycleId}` : ''}` : <span className="muted">—</span>}</td>}
                  <td>
                    {excluded ? (
                      <span className="excluded-label">{t('history.excludedWhy', { reason: e.excludedReason ? t(e.excludedReason) : '—' })}</span>
                    ) : (
                      <span className={`status-word status-word--${statusTone(e)}`}>{statusWord(e.status)}</span>
                    )}
                  </td>
                  <td className="ta-r num">{formatInt(e.counts.passed)}</td>
                  <td className={`ta-r num${e.counts.failed && !excluded ? ' is-bad' : ''}`}>{formatInt(e.counts.failed)}</td>
                  <td className="ta-r num">{formatInt(e.counts.skipped)}</td>
                  <td className="ta-r num">
                    {isIncompleteExecution(e) ? (
                      <span className="rate--partial" title={t('rate.partialTitle', { rate: formatRate(e.passRate), n: e.counts.total })}>
                        {t('rate.partial')}
                      </span>
                    ) : (
                      formatRate(e.passRate, 2)
                    )}
                  </td>
                  <td className="ta-r num">
                    {d === null ? (
                      <span className="muted">—</span>
                    ) : (
                      <span className={`delta delta--${deltaTone(d, s.config.attentionDropPp)}`}>{formatSignedPp(d, 2)}</span>
                    )}
                  </td>
                  <td className="ta-r num">{formatRunDuration(e.startedAt, e.finishedAt)}</td>
                  <td className="ta-r">
                    <ExternalLink className="icon-link" href={rp(e.launchId)} title={t('link.openLaunch', { id: e.launchId })}>
                      <span className="visually-hidden">{t('link.openLaunchShort', { id: e.launchId })}</span>
                    </ExternalLink>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <button type="button" className="link-btn ledger__more" onClick={() => setLimit((l) => l + 10)}>
          {t('ledger.more', { n: Math.min(10, rows.length - limit), rest: rows.length - limit })}
        </button>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ provenance

function Provenance({ s, snapshot }: { s: StreamSnapshot; snapshot: PortfolioSnapshot }) {
  const c = s.config;
  return (
    <details className="panel provenance">
      <summary>
        <span className="panel__title">{t('prov.title')}</span>
        <span className="panel__sub">{t('prov.sub')}</span>
        <Icon name="chevron" size={14} />
      </summary>
      <div className="prov-grid">
        <dl>
          <dt>{t('prov.selectors')}</dt>
          <dd>
            {Object.entries(c.match).map(([k, v]) => (
              <code key={k}>
                {k} = {v}
              </code>
            ))}
          </dd>
          <dt>{t('prov.excludedTypes')}</dt>
          <dd>
            {c.excludeRunTypes.map((t) => (
              <code key={t}>{t}</code>
            ))}
            <code>mode = DEBUG</code>
          </dd>
          <dt>{t('prov.comparable')}</dt>
          <dd>{t('prov.comparableRule', { key: c.scopeKey, pct: Math.round(c.scopeTolerance * 100) })}</dd>
        </dl>
        <dl>
          <dt>{t('prov.cadence')}</dt>
          <dd>{t('detail.cadence', { cadence: dur(c.cadenceMinutes), grace: dur(c.graceMinutes) })}</dd>
          <dt>{t('prov.thresholds')}</dt>
          <dd>{t('prov.thresholdRule', { rate: formatRate(c.criticalPassRate, 0), pp: c.attentionDropPp })}</dd>
          <dt>{t('col.passRate')}</dt>
          <dd>{t(s.provenance.passRatePolicy)}</dd>
          <dt>{t('prov.attempts')}</dt>
          <dd>{t(s.provenance.attemptPolicy)}</dd>
        </dl>
        <dl>
          <dt>{t('prov.collected')}</dt>
          <dd>{formatFull(s.collectedAt)}</dd>
          <dt>{t('prov.source')}</dt>
          {/* Source and version labels are system metadata and stay verbatim. */}
          <dd>
            {s.provenance.source} · ReportPortal {snapshot.rpVersion}
          </dd>
          <dt>{t('prov.versions')}</dt>
          <dd>{t('prov.versionValues', { query: s.provenance.queryVersion, calc: s.provenance.calculationVersion })}</dd>
          <dt>{t('prov.headline')}</dt>
          <dd>{t(headlineReason(s))}</dd>
        </dl>
      </div>
    </details>
  );
}
