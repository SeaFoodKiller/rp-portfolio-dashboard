import { useEffect, useMemo, useRef } from 'react';
import type { FreshnessState, PortfolioSnapshot, StreamSnapshot } from '../domain/types';
import {
  EXCLUSIONS,
  EXECUTION_FILTERS,
  applyFilters,
  coverageLabel,
  stateDescription,
  stateLabel,
  summarize,
  type CoverageBucket,
  type DisplayState,
} from '../domain/portfolio';
import {
  compareProjects,
  countProjects,
  projectStatusDescription,
  projectStatusLabel,
  signalCounts,
  summarizeProjects,
  type ProjectSort,
  type ProjectStatus,
} from '../domain/projects';
import { t } from '../i18n/t';
import { filtersToHash, navigate, useMediaQuery, type Filters, type GroupBy } from '../state/route';
import {
  consumePortfolioReturnRestore,
  peekPendingPortfolioReturnRestore,
  type PortfolioReturnState,
} from '../state/portfolioReturn';
import { PortfolioMatrix } from '../components/overview';
import {
  PortfolioActionBrief,
  PortfolioCompactStrip,
  ProjectTable,
  isCrossFilterActive,
  type CrossFilter,
} from '../components/portfolio';
import { ProjectPanel } from '../components/ProjectPanel';
import { FilterMenu, Icon, type Option } from '../components/primitives';

const freshnessLabel = (f: string) => t(`filter.freshness.${f as FreshnessState}`);
const PROJECT_SORTS: ProjectSort[] = ['priority', 'name', 'passrate', 'change', 'coverage'];
const STREAM_SORTS: Filters['sort'][] = ['priority', 'change', 'passrate', 'age', 'name'];
const PROJECT_STATUSES: ProjectStatus[] = ['attention', 'gaps', 'ontrack'];
const GROUP_OPTIONS: GroupBy[] = ['project', 'team', 'none'];
/** Filters that narrow only the comparison table; summary and attention always reflect global scope (D6 / DI-06). */
const TABLE_ONLY: (keyof Filters)[] = ['health', 'coverage', 'sig', 'pstatus'];
const GLOBAL_KEYS = ['project', 'team', 'env', 'stream', 'freshness'] as const;

function optionsFor(
  all: StreamSnapshot[],
  scoped: StreamSnapshot[],
  key: (s: StreamSnapshot) => string,
  label?: (v: string) => string,
): Option[] {
  const values = [...new Set(all.map(key))].sort((a, b) => a.localeCompare(b));
  return values.map((v) => ({ value: v, label: label ? label(v) : v, count: scoped.filter((s) => key(s) === v).length }));
}

export function OverviewView({ snapshot, filters, now }: { snapshot: PortfolioSnapshot; filters: Filters; now: Date }) {
  const all = snapshot.streams;
  const totalPortfolioProjects = useMemo(() => new Set(all.map((s) => s.config.project)).size, [all]);
  const comparisonRef = useRef<HTMLElement>(null);
  const comparisonTitleRef = useRef<HTMLHeadingElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const expanded = useMemo(() => new Set(filters.open), [filters.open]);

  const set = (patch: Partial<Filters>) => navigate(filtersToHash({ ...filters, ...patch }), true);
  const clearScope = () =>
    set({
      project: [],
      team: [],
      env: [],
      stream: [],
      freshness: [],
      q: '',
      panel: '',
    });
  const clearTable = () =>
    set({
      health: [],
      coverage: [],
      sig: [],
      pstatus: [],
    });

  const scrollToTable = () =>
    window.setTimeout(() => {
      comparisonTitleRef.current?.focus({ preventScroll: true });
      comparisonRef.current?.scrollIntoView({ block: 'start' });
    }, 30);

  // Global scope (excludes table-only filters per D6 / DI-06)
  const scope = useMemo(() => applyFilters(all, filters, TABLE_ONLY), [all, filters]);
  const summary = useMemo(() => summarize(scope), [scope]);
  const projects = useMemo(() => summarizeProjects(scope, now), [scope, now]);
  const counts = useMemo(() => countProjects(projects), [projects]);
  const signals = useMemo(() => signalCounts(scope), [scope]);

  // Comparison table rows (scope + table-only filters)
  const visibleStreams = useMemo(() => applyFilters(all, filters), [all, filters]);
  const visibleProjects = useMemo(() => {
    const list = filters.pstatus.length ? projects.filter((p) => filters.pstatus.includes(p.status)) : projects;
    return filters.psort === 'priority' ? list : [...list].sort(compareProjects(filters.psort));
  }, [projects, filters.pstatus, filters.psort]);
  const inTable = useMemo(
    () => new Set(filters.view === 'projects' ? visibleProjects.map((p) => p.project) : visibleStreams.map((s) => s.config.project)),
    [filters.view, visibleProjects, visibleStreams],
  );

  const toggleHealth = (s: DisplayState) =>
    set({ health: filters.health.includes(s) ? filters.health.filter((x) => x !== s) : [...filters.health, s] });
  const togglePstatus = (s: ProjectStatus) =>
    set({ pstatus: filters.pstatus.includes(s) ? filters.pstatus.filter((x) => x !== s) : [...filters.pstatus, s] });
  const removeCoverage = (b: CoverageBucket) =>
    set({ coverage: filters.coverage.filter((x) => x !== b) });
  const notCountedCount = summary.coverage.total - summary.coverage.counted;
  const executionProblems = signals.interrupted + signals.setupFailures + signals.noCases;
  const isNotCountedActive =
    filters.coverage.length === EXCLUSIONS.length &&
    EXCLUSIONS.every((b) => filters.coverage.includes(b));
  const isCountedOnlyActive =
    filters.coverage.length === 1 && filters.coverage[0] === 'counted' && filters.health.length === 0 && filters.sig.length === 0;
  const isFailedOnlyActive =
    filters.sig.length === 1 && filters.sig[0] === 'failed-cases' && filters.health.length === 0 && filters.coverage.length === 0;
  const isExecProblemsActive =
    filters.sig.length === EXECUTION_FILTERS.length &&
    EXECUTION_FILTERS.every((v) => filters.sig.includes(v)) &&
    filters.health.length === 0 &&
    filters.coverage.length === 0;
  const isHealthyOnlyActive =
    filters.health.length === 1 && filters.health[0] === 'Healthy' && filters.coverage.length === 0 && filters.sig.length === 0;
  const toggleNotCounted = () =>
    set({ health: [], sig: [], coverage: isNotCountedActive ? [] : [...EXCLUSIONS] });
  const toggleCountedOnly = () =>
    set({ health: [], sig: [], coverage: isCountedOnlyActive ? [] : ['counted'] });
  const toggleFailedOnly = () =>
    set({ health: [], coverage: [], sig: isFailedOnlyActive ? [] : ['failed-cases'] });
  const toggleExecProblems = () =>
    set({ health: [], coverage: [], sig: isExecProblemsActive ? [] : [...EXECUTION_FILTERS] });
  const toggleHealthyOnly = () =>
    set({ coverage: [], sig: [], health: isHealthyOnlyActive ? [] : ['Healthy'] });
  const toggleProject = (project: string) =>
    set({ open: filters.open.includes(project) ? filters.open.filter((x) => x !== project) : [...filters.open, project] });

  /** Summary metrics cross-filter the comparison table (never altering global scope). */
  const crossFilter = (c: CrossFilter) => {
    const on = isCrossFilterActive(filters, c);
    const cleared = { health: [] as DisplayState[], coverage: [] as CoverageBucket[], sig: [] as Filters['sig'], pstatus: [] as ProjectStatus[] };
    if (c.kind === 'pstatus') set({ ...cleared, view: 'projects', pstatus: on ? [] : c.values });
    else if (c.kind === 'sig') set({ ...cleared, view: 'streams', sig: on ? [] : c.values });
    else set({ ...cleared, view: 'streams', coverage: on ? [] : c.values });
    if (!on) scrollToTable();
  };

  // ---- contextual detail panel (URL `panel`): push >=1400px, overlay 1100–1399px, modal <1100px
  const wide = useMediaQuery('(min-width: 1100px)');
  const push = useMediaQuery('(min-width: 1400px)');
  const panelProject = filters.panel ? projects.find((p) => p.project === filters.panel) ?? null : null;
  const returnFocus = useRef<HTMLElement | null>(null);
  const restoredReturnRef = useRef<PortfolioReturnState | null>(null);
  const pendingReturn = useMemo(
    () => peekPendingPortfolioReturnRestore(typeof window !== 'undefined' ? window.location.hash : '#/'),
    [snapshot],
  );
  const suppressPanelInitialFocus = Boolean(
    pendingReturn?.originControlId &&
      (pendingReturn.originControlId.startsWith('panel-') ||
        pendingReturn.originControlId.startsWith('portfolio-ti-panel-') ||
        pendingReturn.originControlId.startsWith('portfolio-ov-panel-') ||
        pendingReturn.originControlId.startsWith('portfolio-detail-panel-')),
  );

  // UX 4: Restore scroll position and originating control focus when returning from Stream Detail
  // or Project Quality via either the in-app Portfolio link or browser Back.
  useEffect(() => {
    const restored = restoredReturnRef.current ?? consumePortfolioReturnRestore(window.location.hash);
    if (!restored) return;
    restoredReturnRef.current = restored;
    const applyRestore = () => {
      window.scrollTo({ top: restored.scrollY, behavior: 'auto' });
      const targetEl =
        (restored.originControlId ? document.getElementById(restored.originControlId) : null) ??
        (restored.targetProject ? document.getElementById(`mrow-${restored.targetProject}`) : null) ??
        (restored.targetProject ? document.getElementById(`project-${restored.targetProject}`) : null);
      if (targetEl && document.contains(targetEl)) {
        targetEl.focus({ preventScroll: true });
      }
    };
    const raf = window.requestAnimationFrame(applyRestore);
    const timer = window.setTimeout(() => {
      applyRestore();
      restoredReturnRef.current = null;
    }, 40);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [snapshot]);

  const openPanel = (project: string) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && !active.closest('.cx')) returnFocus.current = active;
    if (filters.panel === project) closePanel();
    else set({ panel: project });
  };

  const closePanel = () => {
    const project = filters.panel;
    set({ panel: '' });
    window.setTimeout(() => {
      const back = returnFocus.current;
      const usable = back && document.contains(back) && back.matches('button, a[href], tr[tabindex], [tabindex="0"]');
      const target = usable ? back : (document.getElementById(`mrow-${project}`) ?? document.getElementById(`project-${project}`));
      target?.focus();
      returnFocus.current = null;
    }, 0);
  };
  const closePanelRef = useRef(closePanel);
  closePanelRef.current = closePanel;

  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('cx-open', !!panelProject);
    html.classList.toggle('cx-push', !!panelProject && push);
    html.classList.toggle('cx-modal', !!panelProject && !wide);
    return () => html.classList.remove('cx-open', 'cx-push', 'cx-modal');
  }, [panelProject, push, wide]);

  useEffect(() => {
    if (!panelProject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('.fmenu') || (el && !el.closest('.cx') && /input|textarea|select/i.test(el.tagName))) return;
      e.preventDefault();
      closePanelRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panelProject]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (e.key === '/' && !panelProject && !/input|textarea|select/i.test(el?.tagName ?? '')) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelProject]);

  const hasGlobalFilters = Boolean(filters.q.trim()) || GLOBAL_KEYS.some((k) => filters[k].length > 0);
  const hasTableFilters = filters.health.length + filters.coverage.length + filters.sig.length + filters.pstatus.length > 0;
  const department = snapshot.viewer.department;

  const scopeSummaryText = t(hasGlobalFilters ? 'scope.filteredSummary' : 'scope.allAuthorized', {
    projects: t('count.projects', { n: counts.total }),
    streams: t('count.streams', { n: summary.total }),
  });

  const isProjects = filters.view === 'projects';
  const shownCount = isProjects ? visibleProjects.length : visibleStreams.length;
  const totalCount = isProjects ? projects.length : scope.length;

  return (
    <main className="page page--overview" id="main" tabIndex={-1}>
      <header className="masthead">
        <div>
          <p className="department">
            {department ?? t('ovhead.portfolio')}
            {department && snapshot.dataSource === 'demo' && <span className="ovhead__demo">{t('ovhead.demoScope')}</span>}
            {!!snapshot.scaleTestProjects && (
              <span className="ovhead__demo">{t('ovhead.scaleTest', { n: snapshot.scaleTestProjects })}</span>
            )}
          </p>
          <h1>{t('ovhead.title')}</h1>
        </div>
      </header>

      {/* Global Portfolio Scope bar (updates Executive Summary, Management Attention, and Portfolio Comparison) */}
      <section className="scope" aria-label={t('scope.title')}>
        <div className="scope-caption">
          <Icon name="scope" size={14} />
          <b>{t('scope.title')}</b>
        </div>
        <span className="scope-summary num" aria-live="polite">
          {scopeSummaryText}
        </span>
        <div className="scope-tools">
          <FilterMenu
            variant="scope"
            align="right"
            label={t('filter.project')}
            options={optionsFor(all, applyFilters(all, filters, ['project', ...TABLE_ONLY]), (s) => s.config.project)}
            selected={filters.project}
            onChange={(v) => set({ project: v })}
          />
          <FilterMenu
            variant="scope"
            align="right"
            label={t('filter.team')}
            options={optionsFor(all, applyFilters(all, filters, ['team', ...TABLE_ONLY]), (s) => s.config.team)}
            selected={filters.team}
            onChange={(v) => set({ team: v })}
          />
          <FilterMenu
            variant="scope"
            align="right"
            label={t('filter.env')}
            options={optionsFor(all, applyFilters(all, filters, ['env', ...TABLE_ONLY]), (s) => s.config.environment)}
            selected={filters.env}
            onChange={(v) => set({ env: v })}
          />
          <FilterMenu
            variant="scope"
            align="right"
            label={t('filter.stream')}
            options={optionsFor(all, applyFilters(all, filters, ['stream', ...TABLE_ONLY]), (s) => s.config.name)}
            selected={filters.stream}
            onChange={(v) => set({ stream: v })}
          />
          <FilterMenu
            variant="scope"
            align="right"
            label={t('filter.freshness')}
            options={optionsFor(
              all,
              applyFilters(all, filters, ['freshness', ...TABLE_ONLY]),
              (s) => (s.availability === 'unavailable' ? 'missing' : s.freshness.state),
              freshnessLabel,
            )}
            selected={filters.freshness}
            onChange={(v) => set({ freshness: v as FreshnessState[] })}
          />
          <label className="scope-search">
            <Icon name="search" size={13} />
            <input
              ref={searchInputRef}
              id="scope-query"
              type="search"
              placeholder={t('scope.searchPlaceholder')}
              aria-label={t('scope.searchAria')}
              value={filters.q}
              onChange={(e) => set({ q: e.target.value })}
            />
            {!filters.q && <kbd aria-hidden="true">/</kbd>}
          </label>
        </div>

        {hasGlobalFilters && (
          <div className="scope-selected">
            {filters.q && (
              <button
                type="button"
                className="scope-chip"
                aria-label={t('scope.removeChip', { label: filters.q })}
                onClick={() => set({ q: '' })}
              >
                <span>{t('filter.query', { q: filters.q })}</span>
                <Icon name="close" size={11} />
              </button>
            )}
            {GLOBAL_KEYS.flatMap((k) =>
              filters[k].map((v) => {
                const label = k === 'freshness' ? freshnessLabel(v) : v;
                return (
                  <button
                    key={`${k}:${v}`}
                    type="button"
                    className="scope-chip"
                    aria-label={t('scope.removeChip', { label })}
                    onClick={() => set({ [k]: filters[k].filter((x) => x !== v) } as Partial<Filters>)}
                  >
                    <span>{label}</span>
                    <Icon name="close" size={11} />
                  </button>
                );
              }),
            )}
            <button type="button" className="text-button scope-clear" onClick={clearScope}>
              {t('scope.clear')}
            </button>
          </div>
        )}
      </section>

      {isProjects ? (
        <PortfolioActionBrief
          scope={scope}
          summary={summary}
          counts={counts}
          signals={signals}
          projects={projects}
          totalInPortfolio={totalPortfolioProjects}
          snapshot={snapshot}
          filters={filters}
          inTable={inTable}
          selected={filters.panel}
          onFilter={crossFilter}
          onOpen={openPanel}
          onClearScope={clearScope}
          onSwitchStreams={() => set({ view: 'streams', pstatus: [] })}
        />
      ) : (
        <PortfolioCompactStrip
          summary={summary}
          counts={counts}
          signals={signals}
          projects={projects}
          filters={filters}
          selected={filters.panel}
          onFilter={crossFilter}
          onOpen={openPanel}
          onSwitchProjects={() => set({ view: 'projects', health: [], coverage: [], sig: [] })}
        />
      )}

      {/* Portfolio Comparison (table-only filters affect ONLY this section per D6 / DI-06) */}
      <section className={`comparison${!isProjects ? ' comparison--streams' : ''}`} aria-labelledby="comparison-title" ref={comparisonRef} id="portfolio">
        <div className="section-heading comparison-header">
          <div>
            <h2 id="comparison-title" ref={comparisonTitleRef} tabIndex={-1}>
              {t('comparison.title')}
            </h2>
          </div>
          <div className="view-controls">
            <span className="result-count num" role="status">
              {isProjects
                ? t('comparison.projectsShown', { shown: shownCount, total: totalCount })
                : t('comparison.streamsShown', { shown: shownCount, total: totalCount })}
            </span>
            <div className="view-switch" role="group" aria-label={t('view.aria')}>
              <button
                type="button"
                aria-pressed={isProjects}
                onClick={() => !isProjects && set({ view: 'projects', health: [], coverage: [], sig: [] })}
              >
                {t('view.projects', { n: projects.length })}
              </button>
              <button
                type="button"
                aria-pressed={!isProjects}
                onClick={() => isProjects && set({ view: 'streams', pstatus: [] })}
              >
                {t('view.streams', { n: scope.length })}
              </button>
            </div>
          </div>
        </div>

        <div className="table-filters">
          <span className="label">{t('comparison.tableOnly')}</span>
          {isProjects ? (
            <div className="filter-pills" role="group" aria-label={t('chips.statusAria')}>
              {PROJECT_STATUSES.map((s) => {
                const active = filters.pstatus.includes(s);
                const count = counts.byStatus[s];
                return (
                  <button
                    key={s}
                    type="button"
                    className="filter-pill"
                    aria-pressed={active}
                    disabled={count === 0 && !active}
                    title={t(projectStatusDescription(s))}
                    onClick={() => togglePstatus(s)}
                  >
                    <span>{t(projectStatusLabel(s))}</span>
                    <span className="filter-pill__n num">{count}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="filter-pills" role="group" aria-label={t('chips.stateAria')}>
              <button
                type="button"
                className="filter-pill"
                data-testid="filter-streams-all"
                aria-pressed={!hasTableFilters}
                onClick={clearTable}
              >
                <span>{t('pf.cmp.quickAll')}</span>
                <span className="filter-pill__n num">{scope.length}</span>
              </button>
              <button
                type="button"
                className="filter-pill"
                data-testid="filter-streams-failed"
                aria-pressed={isFailedOnlyActive}
                disabled={signals.failedCases === 0 && !isFailedOnlyActive}
                onClick={toggleFailedOnly}
              >
                <span>{t('pf.cmp.quickFailed')}</span>
                <span className="filter-pill__n num">{signals.failedCases}</span>
              </button>
              <button
                type="button"
                className="filter-pill filter-pill--not-counted"
                data-testid="filter-not-counted"
                aria-pressed={isNotCountedActive}
                disabled={notCountedCount === 0 && !isNotCountedActive}
                title={t('comparison.notCountedTitle')}
                onClick={toggleNotCounted}
              >
                <span>{t('comparison.notCounted')}</span>
                <span className="filter-pill__n num">{notCountedCount}</span>
              </button>
              <button
                type="button"
                className="filter-pill"
                data-testid="filter-streams-exec"
                aria-pressed={isExecProblemsActive}
                disabled={executionProblems === 0 && !isExecProblemsActive}
                onClick={toggleExecProblems}
              >
                <span>{t('pf.cmp.quickExec')}</span>
                <span className="filter-pill__n num">{executionProblems}</span>
              </button>
              <button
                type="button"
                className="filter-pill"
                data-testid="filter-streams-counted"
                aria-pressed={isCountedOnlyActive}
                disabled={summary.coverage.counted === 0 && !isCountedOnlyActive}
                onClick={toggleCountedOnly}
              >
                <span>{t('pf.cmp.quickCounted')}</span>
                <span className="filter-pill__n num">{summary.coverage.counted}</span>
              </button>
              <button
                type="button"
                className="filter-pill"
                data-testid="filter-streams-healthy"
                aria-pressed={isHealthyOnlyActive}
                disabled={summary.byState.Healthy === 0 && !isHealthyOnlyActive}
                onClick={toggleHealthyOnly}
              >
                <span>{t('pf.cmp.quickHealthy')}</span>
                <span className="filter-pill__n num">{summary.byState.Healthy}</span>
              </button>
              {!isHealthyOnlyActive &&
                filters.health.map((s) => (
                  <button
                    key={`health:${s}`}
                    type="button"
                    className="scope-chip"
                    aria-label={t('scope.removeChip', { label: t(stateLabel(s)) })}
                    title={t(stateDescription(s))}
                    onClick={() => toggleHealth(s)}
                  >
                    <span>{t(stateLabel(s))}</span>
                    <Icon name="close" size={11} />
                  </button>
                ))}
              {!isFailedOnlyActive &&
                !isExecProblemsActive &&
                filters.sig.map((v) => (
                  <button
                    key={`sig:${v}`}
                    type="button"
                    className="scope-chip"
                    aria-label={t('scope.removeChip', { label: t(`sigfilter.${v}`) })}
                    onClick={() => set({ sig: filters.sig.filter((x) => x !== v) })}
                  >
                    <span>{t(`sigfilter.${v}`)}</span>
                    <Icon name="close" size={11} />
                  </button>
                ))}
              {!isNotCountedActive &&
                !isCountedOnlyActive &&
                filters.coverage.map((c) => (
                  <button
                    key={`cov:${c}`}
                    type="button"
                    className="scope-chip"
                    aria-label={t('scope.removeChip', { label: t(coverageLabel(c)) })}
                    onClick={() => removeCoverage(c)}
                  >
                    <span>{t(coverageLabel(c))}</span>
                    <Icon name="close" size={11} />
                  </button>
                ))}
            </div>
          )}

          {hasTableFilters && (
            <button type="button" className="text-button clear-table-btn" onClick={clearTable}>
              {t('comparison.clearTable')}
            </button>
          )}

          <div className="table-sort">
            {!isProjects && (
              <label className="compact-select">
                <span className="visually-hidden">{t('group.aria')}</span>
                <select value={filters.group} onChange={(e) => set({ group: e.target.value as GroupBy })} aria-label={t('group.aria')}>
                  {GROUP_OPTIONS.map((g) => (
                    <option key={g} value={g}>
                      {t('comparison.groupOption', { label: t(`group.${g}`) })}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" size={12} />
              </label>
            )}
            <label className="compact-select">
              <span className="visually-hidden">{t('sort.label')}</span>
              {isProjects ? (
                <select value={filters.psort} onChange={(e) => set({ psort: e.target.value as ProjectSort })} aria-label={t('sort.label')}>
                  {PROJECT_SORTS.map((v) => (
                    <option key={v} value={v}>
                      {t('sort.option', { label: t(`sort.project.${v}`) })}
                    </option>
                  ))}
                </select>
              ) : (
                <select value={filters.sort} onChange={(e) => set({ sort: e.target.value as Filters['sort'] })} aria-label={t('sort.label')}>
                  {STREAM_SORTS.map((v) => (
                    <option key={v} value={v}>
                      {t('sort.option', { label: t(`sort.stream.${v}`) })}
                    </option>
                  ))}
                </select>
              )}
              <Icon name="chevron" size={12} />
            </label>
          </div>
        </div>
        {!isProjects && hasTableFilters && (
          <p className="table-only-hint" data-testid="table-only-hint">
            {t('pf.cmp.tableOnlyHint')}
          </p>
        )}

        {isProjects ? (
          <ProjectTable
            projects={visibleProjects}
            snapshot={snapshot}
            now={now}
            expanded={expanded}
            selected={filters.panel}
            onToggle={toggleProject}
            onOpen={openPanel}
            onClearTable={hasTableFilters ? clearTable : undefined}
            onClearScope={hasGlobalFilters ? clearScope : undefined}
          />
        ) : (
          <PortfolioMatrix
            streams={visibleStreams}
            group={filters.group}
            sort={filters.sort}
            now={now}
            snapshot={snapshot}
            onClearFilters={hasTableFilters ? clearTable : undefined}
            onClearScope={hasGlobalFilters ? clearScope : undefined}
          />
        )}

        <p className="table-foot">{t('comparison.foot')}</p>
      </section>

      {panelProject && (
        <ProjectPanel
          p={panelProject}
          snapshot={snapshot}
          now={now}
          modal={!wide}
          onClose={closePanel}
          suppressInitialFocus={suppressPanelInitialFocus}
        />
      )}
    </main>
  );
}
