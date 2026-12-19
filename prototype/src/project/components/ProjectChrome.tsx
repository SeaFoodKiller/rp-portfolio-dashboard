/**
 * Project Quality Intelligence V1 — Application Shell TopBar, Persistent Context Ribbon,
 * Explicit Filter Ownership Chips (DI-06), and Table Density / View Settings Popover (FR-05, FR-06).
 */
import { useEffect, useRef, useState } from 'react';
import type {
  AttributeDimensionSummary,
  ProjectOverviewDto,
  ProjectScopeOption,
} from '../../domain/projectTypes';
import type { ProjectMode } from '../../state/route';
import { buildFullTabUrl, isEmbeddedInRp } from '../../data/rpEntry';
import { projectLaunchesUrl } from '../../data/rpLinks';
import { LOCALES, type AppLocale } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink, Icon } from '../../components/primitives';
import {
  DEFAULT_VIEW_PREFS,
  fmtCount,
  hasActiveSharedFilters,
  hasFailuresLocalFilters,
  type FailuresLocalFilters,
  type SharedFilters,
  type TableDensity,
  type ViewPreferences,
  type WindowOption,
} from '../state';
import {
  armPortfolioReturnRestore,
  getActivePortfolioReturn,
  shouldCaptureNavigationClick,
} from '../../state/portfolioReturn';

export interface ProjectChromeProps {
  project: string;
  knownProjects?: string[];
  overview: ProjectOverviewDto | null;
  mode: ProjectMode;
  onModeChange: (mode: ProjectMode) => void;
  onProjectSwitch: (project: string) => void;
  scopes: ProjectScopeOption[];
  scopeId: string;
  onScopeChange: (scopeId: string) => void;
  windowOpt: WindowOption;
  onWindowChange: (win: WindowOption) => void;
  dimensions: AttributeDimensionSummary[];
  groupBy: string;
  onGroupByChange: (dim: string) => void;
  shared: SharedFilters;
  onSearchChange: (q: string) => void;
  onRemoveSharedAttr: (dim: string, val: string) => void;
  onClearShared: () => void;
  anchorLaunchId: number | null;
  currentLaunchId: number | null;
  onClearAnchor: () => void;
  brushRange: [number, number] | null;
  onClearBrush: () => void;
  failuresLocal: FailuresLocalFilters;
  compareCandId: number | null;
  viewPrefs: ViewPreferences;
  onViewPrefsChange: (next: ViewPreferences) => void;
  hasExternalIssues: boolean;
  hasLayerDim: boolean;
  hasPriorityDim: boolean;
  failCount: number | null;
  compareChangedCount: number | null;
  diagCount: number;
  refreshing: boolean;
  onRefresh: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  searchInputRef: React.RefObject<HTMLInputElement>;
  /** Strictly default-off V3 cross-launch search capability flag. When false/omitted, renders zero cross-launch UI. */
  crossLaunchSearchEnabled?: boolean;
  onOpenCrossLaunchSearch?: (seedQuery?: string, triggerEl?: HTMLElement | null) => void;
}

const WINDOW_OPTIONS: Array<{ value: WindowOption; labelKey: string }> = [
  { value: '7d', labelKey: 'pj.win.7d' },
  { value: '14d', labelKey: 'pj.win.14d' },
  { value: '30d', labelKey: 'pj.win.30d' },
  { value: '5r', labelKey: 'pj.win.5r' },
  { value: '10r', labelKey: 'pj.win.10r' },
  { value: '20r', labelKey: 'pj.win.20r' },
  { value: '30r', labelKey: 'pj.win.30r' },
  { value: 'all', labelKey: 'pj.win.all' },
];

export function ProjectChrome(props: ProjectChromeProps) {
  const {
    project,
    knownProjects,
    overview,
    mode,
    onModeChange,
    onProjectSwitch,
    scopes,
    scopeId,
    onScopeChange,
    windowOpt,
    onWindowChange,
    dimensions,
    groupBy,
    onGroupByChange,
    shared,
    onSearchChange,
    onRemoveSharedAttr,
    onClearShared,
    anchorLaunchId,
    currentLaunchId,
    onClearAnchor,
    brushRange,
    onClearBrush,
    failuresLocal,
    compareCandId,
    viewPrefs,
    onViewPrefsChange,
    hasExternalIssues,
    hasLayerDim,
    hasPriorityDim,
    failCount,
    compareChangedCount,
    diagCount,
    refreshing,
    onRefresh,
    theme,
    onToggleTheme,
    searchInputRef,
    crossLaunchSearchEnabled = false,
    onOpenCrossLaunchSearch,
  } = props;

  const { locale, setLocale } = useI18n();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchPopOpen, setSearchPopOpen] = useState(false);
  const popoverWrapRef = useRef<HTMLDivElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const splitSearchBtnRef = useRef<HTMLButtonElement>(null);
  const embedded = isEmbeddedInRp();
  const activePortfolioReturn = getActivePortfolioReturn({ project });
  const portfolioHref = activePortfolioReturn?.hash ?? '#/';

  useEffect(() => {
    if (!crossLaunchSearchEnabled) setSearchPopOpen(false);
  }, [crossLaunchSearchEnabled]);

  useEffect(() => {
    if (!searchPopOpen) return;
    const onDocDown = (ev: MouseEvent) => {
      const target = ev.target instanceof Node ? ev.target : null;
      if (target && searchWrapRef.current?.contains(target)) return;
      setSearchPopOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [searchPopOpen]);

  // FR-06: Outside clicks dismiss View Settings WITHOUT consuming/swallowing the user's intended click!
  // We do NOT render a backdrop and we NEVER call preventDefault() or stopPropagation() here.
  useEffect(() => {
    if (!settingsOpen) return;
    const onOutsidePointer = (ev: MouseEvent) => {
      const target = ev.target instanceof Node ? ev.target : null;
      if (target && popoverWrapRef.current?.contains(target)) return;
      setSettingsOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setSettingsOpen(false);
        settingsBtnRef.current?.focus();
      }
    };
    document.addEventListener('click', onOutsidePointer, false);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onOutsidePointer, false);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  const setDensity = (d: TableDensity) => {
    onViewPrefsChange({ ...viewPrefs, tableDensity: d });
  };

  const toggleCol = (col: keyof ViewPreferences['columns']) => {
    const nextVal = !viewPrefs.columns[col];
    onViewPrefsChange({
      ...viewPrefs,
      columns: { ...viewPrefs.columns, [col]: nextVal },
    });
  };

  const toggleSignal = (sig: keyof ViewPreferences['signals']) => {
    onViewPrefsChange({
      ...viewPrefs,
      signals: { ...viewPrefs.signals, [sig]: !viewPrefs.signals[sig] },
    });
  };

  const resetViewPrefs = () => {
    onViewPrefsChange({
      ...DEFAULT_VIEW_PREFS,
      columns: { ...DEFAULT_VIEW_PREFS.columns },
      signals: { ...DEFAULT_VIEW_PREFS.signals },
    });
  };

  const isHistoricalAnchor = anchorLaunchId !== null && anchorLaunchId !== currentLaunchId;
  const activeSharedChips: Array<{ key: string; label: string; kind: 'shared' | 'amber'; onRemove: () => void }> = [];
  const inactiveNotices: Array<{ key: string; label: string; title: string; dataKeys?: string; onClick: () => void }> = [];

  for (const [dim, vals] of Object.entries(shared.attrs)) {
    const dimLabel = dim === '__SUITE__' ? t('pj.dim.suite') : dim;
    for (const val of vals) {
      const disp = val === '__UNATTRIBUTED__' ? t('pj.unattributed') : val;
      activeSharedChips.push({
        key: `attr:${dim}:${val}`,
        label: `${dimLabel}: ${disp}`,
        kind: 'shared',
        onRemove: () => onRemoveSharedAttr(dim, val),
      });
    }
  }
  if (shared.q.trim()) {
    activeSharedChips.push({
      key: 'q',
      label: `${t('pj.chip.search')}: "${shared.q.trim()}"`,
      kind: 'shared',
      onRemove: () => onSearchChange(''),
    });
  }

  if (isHistoricalAnchor) {
    if (mode === 'compare' && compareCandId !== null && compareCandId !== anchorLaunchId) {
      inactiveNotices.push({
        key: 'anchor-inactive',
        label: t('pj.chip.anchorInactive', { id: anchorLaunchId }),
        title: t('pj.chip.anchorInactiveTitle'),
        onClick: onClearAnchor,
      });
    } else {
      activeSharedChips.push({
        key: 'anchor',
        label: t('pj.chip.anchor', { id: anchorLaunchId }),
        kind: 'amber',
        onRemove: onClearAnchor,
      });
    }
  }

  if (brushRange) {
    if (mode === 'overview' || mode === 'stability') {
      activeSharedChips.push({
        key: 'brush',
        label: t('pj.chip.brush', { from: brushRange[0], to: brushRange[1] }),
        kind: 'shared',
        onRemove: onClearBrush,
      });
    } else {
      inactiveNotices.push({
        key: 'brush-inactive',
        label: t('pj.chip.brushInactive', { from: brushRange[0], to: brushRange[1] }),
        title: t('pj.chip.brushInactiveTitle'),
        onClick: onClearBrush,
      });
    }
  }

  if (mode !== 'failures' && hasFailuresLocalFilters(failuresLocal)) {
    const parts = [
      ...failuresLocal.lifecycle.map((v) => t(`pj.lc.${v}`)),
      ...failuresLocal.defect.map((v) => overview?.defectSubtypes[v]?.shortName ?? v),
      ...failuresLocal.signals.map((v) =>
        v === 'retries' ? t('pj.fl.sigHadRetries') : v === 'issue' ? t('pj.fl.sigHasIssue') : t('pj.fl.sigSlow'),
      ),
    ];
    const rawKeys = [
      ...failuresLocal.lifecycle.map((v) => `lifecycle=${v}`),
      ...failuresLocal.defect.map((v) => `defect=${v}`),
      ...failuresLocal.signals.map((v) => `signal=${v}`),
    ];
    inactiveNotices.push({
      key: 'failures-local-saved',
      label: t('pj.chip.savedInFailures', { filters: parts.join(', ') }),
      title: t('pj.chip.savedInFailuresTitle'),
      dataKeys: rawKeys.join(','),
      onClick: () => onModeChange('failures'),
    });
  }

  const showChipsRow = activeSharedChips.length > 0 || inactiveNotices.length > 0;
  const assignedProjects =
    overview?.viewer.assignedProjects ?? (knownProjects && knownProjects.length > 0 ? knownProjects : [project]);
  const rpAllLaunchesUrl = overview
    ? projectLaunchesUrl(overview.rpBaseUrl, overview.rpVersion, project)
    : `/ui/#${encodeURIComponent(project)}/launches/all`;

  return (
    <>
      <header className="pj-topbar">
        <div className="pj-shell pj-topbar-inner">
          <div className="pj-brand-crumb">
            <span className="pj-brand-mark" aria-hidden="true">
              <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
                <rect x="1" y="7" width="3" height="6" rx="0.7" fill="currentColor" />
                <rect x="5.5" y="4" width="3" height="9" rx="0.7" fill="currentColor" />
                <rect x="10" y="1" width="3" height="12" rx="0.7" fill="currentColor" />
              </svg>
            </span>
            <a
              className="pj-crumb-link"
              data-testid="pj-back-portfolio-link"
              href={portfolioHref}
              title={t('pj.nav.backPortfolio')}
              onClick={(e) => {
                if (!shouldCaptureNavigationClick(e)) return;
                const targetHash = activePortfolioReturn
                  ? armPortfolioReturnRestore({ navId: activePortfolioReturn.navId, project })
                  : '#/';
                const params = new URLSearchParams(window.location.search);
                if (params.has('app')) {
                  e.preventDefault();
                  params.delete('app');
                  const qs = params.toString();
                  window.location.assign(`${window.location.pathname}${qs ? `?${qs}` : ''}${targetHash}`);
                }
              }}
            >
              {t('pj.nav.portfolio')}
            </a>
            <span className="pj-crumb-sep" aria-hidden="true">/</span>
            {assignedProjects.length > 1 ? (
              <select
                className="pj-project-select"
                aria-label={t('pj.nav.selectProject')}
                value={project}
                onChange={(e) => onProjectSwitch(e.target.value)}
              >
                {assignedProjects.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            ) : (
              <span className="pj-project-title">{project}</span>
            )}
            <span className="pj-project-tag">{t('pj.brand.tag')}</span>
          </div>

          <nav className="pj-mode-nav" aria-label={t('pj.nav.modesAria')}>
            <button
              type="button"
              className="pj-mode-tab"
              aria-current={mode === 'overview' ? 'page' : undefined}
              onClick={() => onModeChange('overview')}
            >
              {t('pj.mode.overview')}
            </button>
            <button
              type="button"
              className="pj-mode-tab"
              aria-current={mode === 'failures' ? 'page' : undefined}
              onClick={() => onModeChange('failures')}
            >
              {t('pj.mode.failures')}
              {failCount !== null && (
                <span className={`pj-tab-count num${failCount > 0 ? ' alert' : ''}`}>{failCount}</span>
              )}
            </button>
            <button
              type="button"
              className="pj-mode-tab"
              aria-current={mode === 'compare' ? 'page' : undefined}
              onClick={() => onModeChange('compare')}
            >
              {t('pj.mode.compare')}
              {compareChangedCount !== null && <span className="pj-tab-count num">{compareChangedCount}</span>}
            </button>
            <button
              type="button"
              className="pj-mode-tab"
              aria-current={mode === 'stability' ? 'page' : undefined}
              onClick={() => onModeChange('stability')}
            >
              {t('pj.mode.stability')}
              {diagCount > 0 && <span className="pj-tab-count num">{diagCount}</span>}
            </button>
          </nav>

          <div className="pj-topbar-right">
            <ExternalLink className="pj-host-link" href={rpAllLaunchesUrl} title={t('link.allLaunchesOf', { project })}>
              ReportPortal
            </ExternalLink>
            {embedded && (
              <ExternalLink className="pj-host-link" href={buildFullTabUrl()} title={t('pj.nav.openFullViewTitle')}>
                {t('topbar.openFullView')}
              </ExternalLink>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label={t('topbar.refresh')}
              title={t('topbar.refresh')}
            >
              <Icon name="refresh" size={14} className={refreshing ? 'spin' : undefined} />
            </button>
            <label className="lang" title={t('lang.label')}>
              <Icon name="globe" size={14} />
              <select
                aria-label={t('lang.label')}
                value={locale}
                onChange={(e) => setLocale(e.target.value as AppLocale)}
              >
                {LOCALES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <Icon name="chevron" size={11} className="lang__chev" />
            </label>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? t('topbar.themeToLight') : t('topbar.themeToDark')}
              title={theme === 'dark' ? t('topbar.themeToLight') : t('topbar.themeToDark')}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={14} />
            </button>
          </div>
        </div>
      </header>

      <section className="pj-context-bar" aria-label={t('pj.ctx.aria')}>
        <div className="pj-shell">
          <div className="pj-context-row">
            <div className="pj-ctx-group">
              <span className="pj-ctx-label">{t('pj.ctx.scope')}</span>
              <select
                className="pj-ctx-select preset"
                aria-label={t('pj.ctx.scopeAria')}
                value={scopeId}
                onChange={(e) => onScopeChange(e.target.value)}
              >
                {scopes.length === 0 && <option value="">—</option>}
                {scopes.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {overview?.scanIncomplete && overview.totalAvailableLaunches && sc.id === 'obs:all'
                      ? `${sc.label} (${fmtCount(sc.qualifiedCount)} / ${fmtCount(overview.totalAvailableLaunches)})`
                      : `${sc.label} (${fmtCount(sc.qualifiedCount)})`}
                  </option>
                ))}
              </select>
            </div>

            <span className="pj-ctx-divider" aria-hidden="true" />

            <div className="pj-ctx-group">
              <span className="pj-ctx-label">{t('pj.ctx.window')}</span>
              <select
                className="pj-ctx-select"
                aria-label={t('pj.ctx.windowAria')}
                value={windowOpt}
                onChange={(e) => onWindowChange(e.target.value as WindowOption)}
              >
                {WINDOW_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>
            </div>

            <div className="pj-ctx-group">
              <span className="pj-ctx-label">{t('pj.ctx.groupBy')}</span>
              <select
                className="pj-ctx-select"
                aria-label={t('pj.ctx.groupByAria')}
                value={groupBy}
                onChange={(e) => onGroupByChange(e.target.value)}
              >
                {dimensions.length > 0 ? (
                  dimensions.map((d) => (
                    <option key={d.key} value={d.key}>
                      {d.key === '__SUITE__' ? t('pj.dim.suite') : d.label} ({Math.round(d.coveragePct)}%)
                    </option>
                  ))
                ) : (
                  <option value="__SUITE__">{t('pj.dim.suite')}</option>
                )}
              </select>
            </div>

            <div className="pj-ctx-tools">
              {crossLaunchSearchEnabled && onOpenCrossLaunchSearch ? (
                <div
                  className="pj-search-wrap"
                  ref={searchWrapRef}
                  onBlur={(e) => {
                    const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
                    if (!next || !searchWrapRef.current?.contains(next)) {
                      setSearchPopOpen(false);
                    }
                  }}
                >
                  <div className="pj-ctx-search has-cross-launch">
                    <Icon name="search" size={12} />
                    <input
                      ref={searchInputRef}
                      id="pj-global-search"
                      type="search"
                      placeholder={t('pj.ctx.searchPlaceholder')}
                      aria-label={t('pj.ctx.searchAria')}
                      value={shared.q}
                      onFocus={() => setSearchPopOpen(true)}
                      onChange={(e) => onSearchChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && e.shiftKey) {
                          e.preventDefault();
                          setSearchPopOpen(false);
                          onOpenCrossLaunchSearch(shared.q, searchInputRef.current);
                        } else if (e.key === 'Escape' && searchPopOpen) {
                          e.stopPropagation();
                          setSearchPopOpen(false);
                        }
                      }}
                    />
                    {!shared.q && <kbd aria-hidden="true">/</kbd>}
                    <button
                      ref={splitSearchBtnRef}
                      type="button"
                      className="pj-cross-split-btn"
                      data-testid="pj-open-cross-search-btn"
                      aria-label={t('search.entry.buttonAria')}
                      title={t('search.entry.buttonTitle')}
                      onClick={() => {
                        setSearchPopOpen(false);
                        onOpenCrossLaunchSearch(shared.q, splitSearchBtnRef.current);
                      }}
                    >
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2.5 4h11M2.5 8h6.5M2.5 12h4.5" />
                        <circle cx="11.5" cy="10.5" r="2.3" />
                        <path d="m13.2 12.2 1.5 1.5" />
                      </svg>
                    </button>
                  </div>
                  {searchPopOpen && (
                    <div
                      className="pj-search-popover"
                      data-testid="pj-cross-search-popover"
                      role="region"
                      aria-label={t('search.entry.popoverAction')}
                    >
                      <button
                        type="button"
                        className="pj-search-pop-action"
                        data-testid="pj-cross-search-popover-btn"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setSearchPopOpen(false);
                          onOpenCrossLaunchSearch(shared.q, searchInputRef.current);
                        }}
                      >
                        <span className="pj-search-pop-label">
                          <Icon name="search" size={12} />
                          <span>
                            {shared.q.trim()
                              ? t('search.entry.popoverActionWithQuery', { q: shared.q.trim() })
                              : t('search.entry.popoverAction')}
                          </span>
                        </span>
                        <span className="pj-search-pop-kbd" aria-hidden="true">Shift+↵</span>
                      </button>
                      <div className="pj-search-pop-note">{t('search.entry.popoverNote')}</div>
                    </div>
                  )}
                </div>
              ) : (
                <label className="pj-ctx-search">
                  <Icon name="search" size={12} />
                  <input
                    ref={searchInputRef}
                    id="pj-global-search"
                    type="search"
                    placeholder={t('pj.ctx.searchPlaceholder')}
                    aria-label={t('pj.ctx.searchAria')}
                    value={shared.q}
                    onChange={(e) => onSearchChange(e.target.value)}
                  />
                  {!shared.q && <kbd aria-hidden="true">/</kbd>}
                </label>
              )}

              <div className="pj-popover-wrap" ref={popoverWrapRef}>
                <button
                  ref={settingsBtnRef}
                  type="button"
                  className="pj-btn-tool"
                  aria-expanded={settingsOpen}
                  aria-haspopup="dialog"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M2 4h12M2 8h12M2 12h12"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                    <circle cx="5.5" cy="4" r="1.7" fill="var(--surface)" stroke="currentColor" strokeWidth="1.4" />
                    <circle cx="10.5" cy="8" r="1.7" fill="var(--surface)" stroke="currentColor" strokeWidth="1.4" />
                    <circle cx="6.5" cy="12" r="1.7" fill="var(--surface)" stroke="currentColor" strokeWidth="1.4" />
                  </svg>
                  <span>{t('pj.view.btn')}</span>
                </button>

                {settingsOpen && (
                  <div className="pj-popover-panel" role="dialog" aria-label={t('pj.view.dialogAria')}>
                    {/* FR-05: Renamed Table Density with visual row-spacing preview & explicit scope note */}
                    <div className="pj-popover-section">
                      <h4>{t('pj.view.tableDensity')}</h4>
                      <p className="pj-popover-desc">{t('pj.view.tableDensityScope')}</p>
                      <div className="pj-density-preview-grid" role="group" aria-label={t('pj.view.tableDensity')}>
                        <button
                          type="button"
                          className="pj-density-card"
                          aria-pressed={viewPrefs.tableDensity === 'compact'}
                          onClick={() => setDensity('compact')}
                        >
                          <span className="pj-density-card-head">
                            <span>{t('pj.view.compact')}</span>
                            {viewPrefs.tableDensity === 'compact' && <Icon name="check" size={11} />}
                          </span>
                          <span className="pj-density-bars compact" aria-hidden="true">
                            <span style={{ width: '92%' }} />
                            <span style={{ width: '78%' }} />
                            <span style={{ width: '86%' }} />
                          </span>
                        </button>
                        <button
                          type="button"
                          className="pj-density-card"
                          aria-pressed={viewPrefs.tableDensity === 'comfortable'}
                          onClick={() => setDensity('comfortable')}
                        >
                          <span className="pj-density-card-head">
                            <span>{t('pj.view.comfortable')}</span>
                            {viewPrefs.tableDensity === 'comfortable' && <Icon name="check" size={11} />}
                          </span>
                          <span className="pj-density-bars comfortable" aria-hidden="true">
                            <span style={{ width: '92%' }} />
                            <span style={{ width: '78%' }} />
                            <span style={{ width: '86%' }} />
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Workspace-relevant Table Columns (separate from inline signals) */}
                    {mode === 'failures' && (
                      <div className="pj-popover-section">
                        <h4>{t('pj.view.tableColumns')}</h4>
                        <div className="pj-check-grid">
                          <label className={`pj-check-opt${!hasLayerDim ? ' is-disabled' : ''}`}>
                            <input
                              type="checkbox"
                              checked={viewPrefs.columns.layer}
                              disabled={!hasLayerDim}
                              onChange={() => toggleCol('layer')}
                            />
                            <span>{t('pj.view.colLayer')}</span>
                          </label>
                          <label className={`pj-check-opt${!hasPriorityDim ? ' is-disabled' : ''}`}>
                            <input
                              type="checkbox"
                              checked={viewPrefs.columns.priority}
                              disabled={!hasPriorityDim}
                              onChange={() => toggleCol('priority')}
                            />
                            <span>{t('pj.view.colPriority')}</span>
                          </label>
                          <label className="pj-check-opt">
                            <input
                              type="checkbox"
                              checked={viewPrefs.columns.duration}
                              onChange={() => toggleCol('duration')}
                            />
                            <span>{t('pj.view.colDuration')}</span>
                          </label>
                          <label className={`pj-check-opt${!hasExternalIssues ? ' is-disabled' : ''}`}>
                            <input
                              type="checkbox"
                              checked={viewPrefs.columns.issue && hasExternalIssues}
                              disabled={!hasExternalIssues}
                              onChange={() => toggleCol('issue')}
                            />
                            <span>{t('pj.view.colIssue')}</span>
                          </label>
                        </div>
                        {!hasExternalIssues && (
                          <p className="pj-popover-note">{t('pj.view.noExternalIssuesHint')}</p>
                        )}
                      </div>
                    )}

                    {/* Inline Row Details (explicitly separated from Columns; avoids dead couplings) */}
                    <div className="pj-popover-section">
                      <h4>{t('pj.view.inlineSignals')}</h4>
                      <div className="pj-check-grid single">
                        <label className="pj-check-opt">
                          <input
                            type="checkbox"
                            checked={viewPrefs.signals.retryBadge}
                            onChange={() => toggleSignal('retryBadge')}
                          />
                          <span>{t('pj.view.sigRetry')}</span>
                        </label>
                        <label
                          className={`pj-check-opt${mode === 'failures' && !viewPrefs.columns.duration ? ' is-disabled' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={viewPrefs.signals.durDelta}
                            disabled={mode === 'failures' && !viewPrefs.columns.duration}
                            onChange={() => toggleSignal('durDelta')}
                          />
                          <span>{t('pj.view.sigDurDelta')}</span>
                        </label>
                      </div>
                      {mode === 'failures' && !viewPrefs.columns.duration && (
                        <p className="pj-popover-note">{t('pj.view.durColRequiredHint')}</p>
                      )}
                    </div>

                    <div className="pj-popover-foot">
                      <button type="button" className="text-button" onClick={resetViewPrefs}>
                        {t('pj.view.resetDefault')}
                      </button>
                      <button type="button" className="btn btn--sm" onClick={() => setSettingsOpen(false)}>
                        {t('pj.common.done')}
                      </button>
                    </div>
                    <p className="pj-popover-note">{t('pj.view.contractNote')}</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {showChipsRow && (
            <div className="pj-active-chips" role="region" aria-label={t('pj.chips.aria')}>
              {activeSharedChips.length > 0 && (
                <>
                  <span className="pj-chips-label">{t('pj.chips.appliedHere')}</span>
                  {activeSharedChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      className={`pj-chip${chip.kind === 'amber' ? ' amber' : ''}`}
                      onClick={chip.onRemove}
                    >
                      <span>{chip.label}</span>
                      <Icon name="close" size={10} />
                    </button>
                  ))}
                </>
              )}
              {inactiveNotices.map((notice) => (
                <button
                  key={notice.key}
                  type="button"
                  className="pj-chip inactive"
                  title={notice.title}
                  data-filter-keys={notice.dataKeys}
                  onClick={notice.onClick}
                >
                  <span>{notice.label}</span>
                </button>
              ))}
              {hasActiveSharedFilters(shared) && (
                <button type="button" className="pj-chip clear-btn" onClick={onClearShared}>
                  {t('pj.chips.clearShared')}
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
