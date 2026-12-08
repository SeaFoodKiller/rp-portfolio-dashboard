/*
 * Find Test Executions — V3 Shared Query Engine, Draft Diffing & Reusable UI Renderers
 * 100% offline classic script (no ES module imports so file:// and http:// both work cleanly).
 */
(function (global) {
  'use strict';

  var DATA = global.FTE_V3_DATA;
  var I18N = global.FTE_V3_I18N;

  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Inline crisp monochrome SVG icons (zero external icon fonts)
  var ICONS = {
    brand: '<svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><rect x="1" y="7" width="3" height="6" rx="0.7" fill="currentColor"/><rect x="5.5" y="4" width="3" height="9" rx="0.7" fill="currentColor"/><rect x="10" y="1" width="3" height="12" rx="0.7" fill="currentColor"/></svg>',
    search: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.8" stroke="currentColor" stroke-width="1.5"/><path d="M10.8 10.8L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    crossLayers: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2L14 5.2L8 8.4L2 5.2L8 2Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><path d="M2.5 8.5L8 11.4L13.5 8.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.5 11.5L8 14.2L13.5 11.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    filter: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 3.5H13.5M4.5 8H11.5M6.5 12.5H9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    back: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.2 8L10 12.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.6 8H13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    lock: '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.6" stroke="currentColor" stroke-width="1.5"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    moon: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M12.8 10.2A5.5 5.5 0 0 1 5.8 3.2a5.5 5.5 0 1 0 7 7Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    sun: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    density: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>',
    chevDown: '<svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    split: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.6" stroke="currentColor" stroke-width="1.35"/><path d="M7 2.5V13.5" stroke="currentColor" stroke-width="1.35"/></svg>',
    warn: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.2L14.2 13H1.8L8 2.2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.2V9.3M8 11.3H8.01" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
  };

  function emptyQuery() {
    return {
      mode: 'scenarioName',
      text: '',
      statuses: [],
      defects: [],
      window: '14d_auto',
      dateFrom: '',
      dateTo: '',
      launchName: '',
      includeInterrupted: false,
      hasRetries: false,
      lattr: [],
      iattr: []
    };
  }

  function cloneQuery(q) {
    return {
      mode: q.mode || 'scenarioName',
      text: q.text || '',
      statuses: (q.statuses || []).slice(),
      defects: (q.defects || []).slice(),
      window: q.window || '14d_auto',
      dateFrom: q.dateFrom || '',
      dateTo: q.dateTo || '',
      launchName: q.launchName || '',
      includeInterrupted: Boolean(q.includeInterrupted),
      hasRetries: Boolean(q.hasRetries),
      lattr: (q.lattr || []).slice(),
      iattr: (q.iattr || []).slice()
    };
  }

  function arrEq(a, b) {
    if (a.length !== b.length) return false;
    var sa = a.slice().sort();
    var sb = b.slice().sort();
    for (var i = 0; i < sa.length; i++) {
      if (sa[i] !== sb[i]) return false;
    }
    return true;
  }

  function queriesEqual(a, b) {
    if (!a || !b) return false;
    return a.mode === b.mode &&
      (a.text || '').trim() === (b.text || '').trim() &&
      a.window === b.window &&
      (a.dateFrom || '') === (b.dateFrom || '') &&
      (a.dateTo || '') === (b.dateTo || '') &&
      (a.launchName || '').trim() === (b.launchName || '').trim() &&
      Boolean(a.includeInterrupted) === Boolean(b.includeInterrupted) &&
      Boolean(a.hasRetries) === Boolean(b.hasRetries) &&
      arrEq(a.statuses || [], b.statuses || []) &&
      arrEq(a.defects || [], b.defects || []) &&
      arrEq(a.lattr || [], b.lattr || []) &&
      arrEq(a.iattr || [], b.iattr || []);
  }

  // Parse tag preserving colon-in-value (`a:b:c` -> key `a`, value `b:c`) and bare tags (no colon)
  function parseTag(raw) {
    var trimmed = String(raw || '').trim();
    if (!trimmed) return { ok: false, code: 'val.emptyTag' };
    if (trimmed.indexOf(',') !== -1) {
      return { ok: false, code: 'val.commaNotSupported', httpCode: 400, apiCode: 'comma_not_supported' };
    }
    var idx = trimmed.indexOf(':');
    if (idx === -1) {
      return { ok: true, key: null, value: trimmed, raw: trimmed, isBare: true };
    }
    var key = trimmed.slice(0, idx).trim();
    var val = trimmed.slice(idx + 1).trim();
    if (!key || !val) {
      return { ok: false, code: 'val.emptyTag' };
    }
    return { ok: true, key: key, value: val, raw: key + ':' + val, isBare: false };
  }

  function getActiveOrKey(lattrList) {
    var counts = {};
    for (var i = 0; i < lattrList.length; i++) {
      var p = parseTag(lattrList[i]);
      if (p.ok && !p.isBare) {
        counts[p.key] = (counts[p.key] || 0) + 1;
        if (counts[p.key] > 1) return p.key;
      }
    }
    return null;
  }

  function canAddTag(list, scope, raw) {
    var p = parseTag(raw);
    if (!p.ok) return p;
    if (list.indexOf(p.raw) !== -1) {
      return { ok: false, code: 'val.dupTag' };
    }
    if (scope === 'launch') {
      if (list.length >= 8) return { ok: false, code: 'val.lattrMax' };
      if (!p.isBare) {
        var existingSameKey = list.some(function (t) {
          var tp = parseTag(t);
          return tp.ok && !tp.isBare && tp.key === p.key;
        });
        if (existingSameKey) {
          var activeOr = getActiveOrKey(list);
          if (activeOr && activeOr !== p.key) {
            return { ok: false, code: 'val.lattrOrMax', params: { key: activeOr } };
          }
        }
      }
    } else {
      if (list.length >= 5) return { ok: false, code: 'val.iattrMax' };
      if (!p.isBare) {
        var sameCaseKey = list.some(function (t) {
          var tp = parseTag(t);
          return tp.ok && !tp.isBare && tp.key === p.key;
        });
        if (sameCaseKey) {
          return { ok: false, code: 'val.iattrNoOr', params: { key: p.key } };
        }
      }
    }
    return { ok: true, tag: p.raw, parsed: p };
  }

  var ENABLED_SORTS = ['startTime_desc'];
  var TOTAL_ACCURACY_STATES = ['exact', 'exact_within_bounds', 'upper_bound', 'unknown', 'partial_coverage'];
  var ALL_LEAF_STATUSES = ['FAILED', 'PASSED', 'SKIPPED', 'INTERRUPTED'];
  var MIN_CUSTOM_DATE_MS = Date.parse('2000-01-01T00:00:00Z');
  var MAX_CUSTOM_SPAN_MS = 90 * DATA.DAY_MS; // strict 7,776,000,000 ms (BACKEND_CONTRACT_V3 §3.3)

  function validateQuery(q) {
    var txt = (q.text || '').trim();
    if (txt.length > 400) {
      return { ok: false, code: 'val.max400', httpCode: 400, apiCode: 'query_too_long' };
    }
    if (q.mode === 'scenarioName' && txt.length === 1) {
      return { ok: false, code: 'val.minTwoChars', httpCode: 400, apiCode: 'scenario_name_too_short' };
    }
    if (q.window === 'custom') {
      if (!q.dateFrom || !q.dateTo) return { ok: false, code: 'val.customDatesRequired', httpCode: 400, apiCode: 'invalid_window' };
      var fromMs = Date.parse(q.dateFrom + 'T00:00:00Z');
      var toMs = Date.parse(q.dateTo + 'T23:59:59Z');
      if (isNaN(fromMs) || isNaN(toMs)) return { ok: false, code: 'val.customDatesRequired', httpCode: 400, apiCode: 'invalid_window' };
      if (fromMs > toMs) return { ok: false, code: 'val.customDateOrder', httpCode: 400, apiCode: 'invalid_window' };
      var maxDateMs = DATA.NOW_MS + DATA.DAY_MS;
      if (fromMs < MIN_CUSTOM_DATE_MS || toMs > maxDateMs) {
        return { ok: false, code: 'val.customDateBounds', httpCode: 400, apiCode: 'invalid_time_range' };
      }
      if ((toMs - fromMs) > MAX_CUSTOM_SPAN_MS) {
        return { ok: false, code: 'val.customDateMax90', httpCode: 400, apiCode: 'window_exceeds_max' };
      }
    }
    // Check tag comma validation defensively
    for (var i = 0; i < (q.lattr || []).length; i++) {
      if (q.lattr[i].indexOf(',') !== -1) return { ok: false, code: 'val.commaNotSupported', httpCode: 400, apiCode: 'comma_not_supported' };
    }
    for (var j = 0; j < (q.iattr || []).length; j++) {
      if (q.iattr[j].indexOf(',') !== -1) return { ok: false, code: 'val.commaNotSupported', httpCode: 400, apiCode: 'comma_not_supported' };
    }
    // Strict status subset narrowing (DIV-03): selecting all 4 leaf statuses does NOT narrow!
    var uniqStatuses = {};
    (q.statuses || []).forEach(function (s) {
      if (ALL_LEAF_STATUSES.indexOf(s) !== -1) uniqStatuses[s] = true;
    });
    var statusCount = Object.keys(uniqStatuses).length;
    var hasStatusNarrowing = statusCount > 0 && statusCount < ALL_LEAF_STATUSES.length;

    // Empty text requires explicit narrowing (automatic default 14d window AND includeInterrupted=true alone are insufficient)
    var hasExplicitNarrowing =
      txt.length > 0 ||
      hasStatusNarrowing ||
      (q.defects && q.defects.length > 0) ||
      (q.launchName && q.launchName.trim().length > 0) ||
      (q.lattr && q.lattr.length > 0) ||
      (q.iattr && q.iattr.length > 0) ||
      Boolean(q.hasRetries) ||
      q.window !== '14d_auto';

    if (!hasExplicitNarrowing) {
      return { ok: false, code: 'val.needNarrowing', httpCode: 400, apiCode: 'narrowing_required' };
    }
    return { ok: true };
  }

  function countActiveFilters(q) {
    var c = 0;
    if (q.statuses.length) c += q.statuses.length;
    if (q.defects.length) c += q.defects.length;
    if (q.window !== '14d_auto') c += 1;
    if (q.launchName.trim()) c += 1;
    if (q.includeInterrupted) c += 1;
    if (q.hasRetries) c += 1;
    c += q.lattr.length + q.iattr.length;
    return c;
  }

  function matchLaunchAttrs(launchAttrs, lattrQuery) {
    if (!lattrQuery || lattrQuery.length === 0) return true;
    var grouped = {};
    var bares = [];
    for (var i = 0; i < lattrQuery.length; i++) {
      var p = parseTag(lattrQuery[i]);
      if (!p.ok) continue;
      if (p.isBare) {
        bares.push(p.raw);
      } else {
        if (!grouped[p.key]) grouped[p.key] = [];
        grouped[p.key].push(p.raw);
      }
    }
    // Bare tags: AND
    for (var b = 0; b < bares.length; b++) {
      if (launchAttrs.indexOf(bares[b]) === -1) return false;
    }
    // Different keys: AND; same key: OR
    var keys = Object.keys(grouped);
    for (var k = 0; k < keys.length; k++) {
      var allowed = grouped[keys[k]];
      var matched = allowed.some(function (tag) { return launchAttrs.indexOf(tag) !== -1; });
      if (!matched) return false;
    }
    return true;
  }

  // Strictly matches item's OWN attributes ONLY (never inherited launch attributes!)
  function matchOwnCaseAttrs(itemAttrs, iattrQuery) {
    if (!iattrQuery || iattrQuery.length === 0) return true;
    for (var i = 0; i < iattrQuery.length; i++) {
      if (itemAttrs.indexOf(iattrQuery[i]) === -1) return false;
    }
    return true;
  }

  function computeWindowBounds(q) {
    var now = DATA.NOW_MS;
    var day = DATA.DAY_MS;
    if (q.window === '24h') return { from: now - day, to: now };
    if (q.window === '7d') return { from: now - 7 * day, to: now };
    if (q.window === '30d') return { from: now - 30 * day, to: now };
    if (q.window === '90d') return { from: now - 90 * day, to: now };
    if (q.window === 'custom' && q.dateFrom && q.dateTo) {
      return {
        from: Date.parse(q.dateFrom + 'T00:00:00Z'),
        to: Date.parse(q.dateTo + 'T23:59:59Z')
      };
    }
    return { from: now - 14 * day, to: now };
  }

  function sortItems(rows, sortKey) {
    var copy = rows.slice();
    copy.sort(function (a, b) {
      if (sortKey === 'startTime_asc') {
        return (a.startMs - b.startMs) || (a.itemId - b.itemId);
      }
      if (sortKey === 'name_asc') {
        var cmpA = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
        return cmpA !== 0 ? cmpA : (a.itemId - b.itemId);
      }
      if (sortKey === 'name_desc') {
        var cmpD = b.name.toLowerCase().localeCompare(a.name.toLowerCase());
        return cmpD !== 0 ? cmpD : (b.itemId - a.itemId);
      }
      if (sortKey === 'status_asc') {
        var cmpS = a.status.localeCompare(b.status);
        return cmpS !== 0 ? cmpS : (a.itemId - b.itemId);
      }
      // Default: startTime DESC, itemId DESC
      return (b.startMs - a.startMs) || (b.itemId - a.itemId);
    });
    return copy;
  }

  function executeSearch(projectKey, q, opts) {
    opts = opts || {};
    var proj = DATA.projects[projectKey];
    var simState = opts.simState || 'normal';
    var page = Math.max(1, Math.min(200, opts.page || 1));
    var pageSize = opts.pageSize || 50;
    var sort = opts.sort || 'startTime_desc';
    var optInBounded18 = Boolean(opts.optInBounded18);

    // DIV-01: Per BACKEND_CONTRACT_V3 §3.5, only startTime_desc is enabled at MVP
    if (ENABLED_SORTS.indexOf(sort) === -1) {
      return { ok: false, error: 'sort_not_enabled', httpStatus: 400 };
    }

    if (simState === 'err_403_revoked') {
      return { ok: false, error: 'err_403_revoked', httpStatus: 403 };
    }
    if (simState === 'err_429') {
      return { ok: false, error: 'err_429', httpStatus: 429, retryAfterSec: 2 };
    }
    if (simState === 'err_504') {
      return { ok: false, error: 'err_504', httpStatus: 504 };
    }
    if (simState === 'err_502') {
      return { ok: false, error: 'err_502', httpStatus: 502 };
    }
    if (simState === 'err_410' && opts.isPaging) {
      return { ok: false, error: 'err_410', httpStatus: 410 };
    }
    if (simState === 'err_409_deleted' && !optInBounded18) {
      return { ok: false, error: 'err_409_deleted', httpStatus: 409 };
    }
    if (simState === 'err_409_modified' && !optInBounded18) {
      return { ok: false, error: 'err_409_modified', httpStatus: 409 };
    }

    var bounds = computeWindowBounds(q);
    var launchNameSub = (q.launchName || '').trim().toLowerCase();

    var candidateLaunches = proj.launches.filter(function (l) {
      if (l.mode !== 'DEFAULT') return false;
      // DIV-05: Always exclude IN_PROGRESS launches on every search path
      if (l.status === 'IN_PROGRESS') return false;
      if (!q.includeInterrupted && l.status === 'INTERRUPTED') return false;
      if (l.startMs < bounds.from || l.startMs > bounds.to) return false;
      if (launchNameSub && l.name.toLowerCase().indexOf(launchNameSub) === -1) return false;
      if (!matchLaunchAttrs(l.attrs, q.lattr)) return false;
      return true;
    });
    candidateLaunches.sort(function (a, b) {
      return (b.startMs - a.startMs) || (b.launchId - a.launchId);
    });

    var pathKind = 'strategy_a_plus';
    var noticeKind = null;
    var coveredLaunches = candidateLaunches;
    var failedLaunchIds = [];
    var candidateCountDisplay = candidateLaunches.length;
    var coveredCountDisplay = candidateLaunches.length;

    if (optInBounded18 && (simState === 'err_409_deleted' || simState === 'err_409_modified')) {
      pathKind = 'path_d_opt_in';
      noticeKind = 'path_d_opt_in';
      coveredLaunches = candidateLaunches.slice(0, 18);
      coveredCountDisplay = coveredLaunches.length;
    } else if (simState === 'partial_cap') {
      pathKind = 'strategy_a_plus_capped';
      noticeKind = 'partial_cap';
      candidateCountDisplay = proj.simulatedServerMeta.partialCapCandidateLaunches;
      coveredCountDisplay = proj.simulatedServerMeta.partialCapCoveredLaunches;
    } else if (simState === 'partial_launch_fail') {
      pathKind = 'path_d_partial_fail';
      noticeKind = 'partial_launch_fail';
      var keepCount = candidateLaunches.length > 1
        ? Math.max(1, Math.min(12, candidateLaunches.length - 1))
        : candidateLaunches.length;
      coveredLaunches = candidateLaunches.slice(0, keepCount);
      failedLaunchIds = candidateLaunches.slice(keepCount).map(function (l) { return l.launchId; });
      coveredCountDisplay = coveredLaunches.length;
    } else if (simState === 'path_d_operator') {
      pathKind = 'path_d_operator';
      noticeKind = 'path_d_operator';
      coveredLaunches = candidateLaunches.slice(0, 18);
      coveredCountDisplay = coveredLaunches.length;
      if (candidateCountDisplay <= 18) candidateCountDisplay = Math.max(candidateCountDisplay, 24);
    } else if (simState === 'path_d_unconfigured' || !proj.anchorFilterConfigured) {
      pathKind = 'path_d_unconfigured';
      noticeKind = 'path_d_unconfigured';
      coveredLaunches = candidateLaunches.slice(0, 18);
      coveredCountDisplay = coveredLaunches.length;
      if (candidateLaunches.length <= 18 && simState === 'path_d_unconfigured') {
        candidateCountDisplay = Math.max(candidateLaunches.length, 24);
      }
    }

    var coveredSet = {};
    coveredLaunches.forEach(function (l) { coveredSet[l.launchId] = true; });

    var txt = (q.text || '').trim();
    var txtLower = txt.toLowerCase();
    var hasIattr = Boolean(q.iattr && q.iattr.length > 0);
    var isTcidPostFilter = Boolean(txt && q.mode === 'testCaseId');
    var requiresPostFilter = hasIattr || isTcidPostFilter;
    var effectiveStatuses = (q.statuses || []).slice();
    // Defect types implicitly require FAILED status
    if (q.defects && q.defects.length > 0 && effectiveStatuses.indexOf('FAILED') === -1) {
      effectiveStatuses.push('FAILED');
    }

    // Track simulated upstream pre-post-filter candidate count for accurate upper_bound disclosure (DIV-02)
    var targetTcidHashes = {};
    if (isTcidPostFilter) {
      proj.items.forEach(function (it) {
        if (it.testCaseId === txt && it.testCaseHash) targetTcidHashes[it.testCaseHash] = true;
      });
    }
    var prePostFilterCount = 0;

    var matched = proj.items.filter(function (item) {
      // Enforce leaf invariants
      if (!(item.hasStats && !item.hasChildren && item.statsTotal === 1)) return false;
      if (!coveredSet[item.launchId]) return false;
      if (effectiveStatuses.length > 0 && effectiveStatuses.indexOf(item.status) === -1) return false;
      if (q.defects && q.defects.length > 0) {
        if (!item.defect || q.defects.indexOf(item.defect.code) === -1) return false;
      }
      if (q.hasRetries && !item.hasRetries) return false;
      if (txt && q.mode !== 'testCaseId') {
        if (item.name.toLowerCase().indexOf(txtLower) === -1) return false;
      }
      // Check upstream pre-post-filter match (inherits launch attrs + 32-bit testCaseHash)
      var upstreamTcidHit = !isTcidPostFilter || (item.testCaseId === txt || (item.testCaseHash && targetTcidHashes[item.testCaseHash]));
      var upstreamAttrHit = !hasIattr || q.iattr.every(function (tag) {
        return item.itemAttrs.indexOf(tag) !== -1 || item.launchAttrs.indexOf(tag) !== -1;
      });
      if (upstreamTcidHit && upstreamAttrHit) prePostFilterCount += 1;

      if (isTcidPostFilter) {
        // Strict exact case-sensitive match (never hash-only!)
        if (item.testCaseId !== txt) return false;
      }
      if (!matchOwnCaseAttrs(item.itemAttrs, q.iattr)) return false;
      return true;
    });

    var sorted = sortItems(matched, sort);
    var totalMatched = sorted.length;
    var totalPages = Math.max(1, Math.ceil(totalMatched / pageSize));
    var safePage = Math.min(page, totalPages);
    var startIdx = (safePage - 1) * pageSize;
    var pageRows = sorted.slice(startIdx, startIdx + pageSize);
    var hasNext = (startIdx + pageRows.length) < totalMatched;

    // DIV-04: Key pageDuplicateInLaunch strictly by `${launchId}::${testCaseId}` (same physical launch ONLY!)
    var tcCounts = {};
    pageRows.forEach(function (r) {
      if (r.testCaseId) {
        var dk = r.launchId + '::' + r.testCaseId;
        tcCounts[dk] = (tcCounts[dk] || 0) + 1;
      }
    });

    // DIV-02 + AUD-34 (BACKEND_CONTRACT_V3 §8.3):
    // partial_coverage (totalElements: null, upperBoundTotalElements: null) is strictly reserved for
    // partial launch failures / scan-budget / deadline halts. Pure 200/540 cap emits upper_bound or exact_within_bounds!
    var isPartialFail = (pathKind === 'path_d_partial_fail');
    var isBounded = (pathKind !== 'strategy_a_plus');
    var totalKind;
    var upperBoundTotalElements = null;
    if (isPartialFail) {
      totalKind = 'partial_coverage';
      upperBoundTotalElements = null;
    } else if (requiresPostFilter && hasNext) {
      totalKind = 'upper_bound';
      upperBoundTotalElements = Math.max(prePostFilterCount, totalMatched);
    } else if (isBounded) {
      totalKind = 'exact_within_bounds';
    } else {
      totalKind = 'exact';
    }
    var hideExactTotal = (totalKind === 'upper_bound' || totalKind === 'unknown' || totalKind === 'partial_coverage');

    var sessionExpiredNotice = (simState === 'err_410' && !opts.isPaging);

    return {
      ok: true,
      sessionToken: 'mock-sess-' + projectKey + '-' + (opts.epoch || 1),
      project: projectKey,
      page: safePage,
      pageSize: pageSize,
      sort: sort,
      rows: pageRows,
      dupTcidMap: tcCounts,
      fromIndex: totalMatched === 0 ? 0 : startIdx + 1,
      toIndex: startIdx + pageRows.length,
      hasPrev: safePage > 1,
      hasNext: hasNext,
      totalKind: totalKind,
      totalAccuracy: totalKind,
      total: hideExactTotal ? null : totalMatched,
      totalElements: hideExactTotal ? null : totalMatched,
      upperBoundTotalElements: upperBoundTotalElements,
      knownPages: hideExactTotal ? null : totalPages,
      atLeast: startIdx + pageRows.length + (hasNext ? 1 : 0),
      hasIattrPostFilter: hasIattr,
      requiresPostFilter: requiresPostFilter,
      pathKind: pathKind,
      noticeKind: noticeKind,
      sessionExpiredHint: sessionExpiredNotice,
      candidateLaunches: candidateCountDisplay,
      coveredLaunches: coveredCountDisplay,
      failedLaunchIds: failedLaunchIds,
      simulatedRowTotal: proj.simulatedServerMeta.simulatedRowCount,
      actualMatchedForDebug: totalMatched
    };
  }

  function fetchExecutionDetail(projectKey, launchId, itemId, accessRevoked) {
    if (accessRevoked) {
      return { ok: false, error: 'err_403_revoked' };
    }
    var proj = DATA.projects[projectKey];
    if (!proj) return { ok: false, error: 'deleted_404' };
    var target = null;
    for (var i = 0; i < proj.items.length; i++) {
      var it = proj.items[i];
      if (it.launchId === launchId && it.itemId === itemId) {
        target = it;
        break;
      }
    }
    if (!target) return { ok: false, error: 'deleted_404' };
    if (target.unavailable) {
      return { ok: false, error: target.unavailable, item: target };
    }
    var siblings = [];
    if (target.testCaseId) {
      siblings = proj.items.filter(function (it) {
        return it.launchId === target.launchId && it.testCaseId === target.testCaseId;
      });
    }
    return {
      ok: true,
      item: target,
      ambiguousSiblings: siblings,
      rpItemUrl: '#rp-mock/' + encodeURIComponent(projectKey) + '/launches/all/' + target.launchId + '/' + target.itemId,
      rpLaunchUrl: '#rp-mock/' + encodeURIComponent(projectKey) + '/launches/all/' + target.launchId
    };
  }

  function getTagSuggestions(projectKey, scope, queryText, existingList) {
    var proj = DATA.projects[projectKey];
    var source = scope === 'launch' ? proj.launchTagSuggestions : proj.caseTagSuggestions;
    var q = (queryText || '').trim().toLowerCase();
    return source
      .filter(function (tag) {
        if (existingList.indexOf(tag) !== -1) return false;
        if (!q) return true;
        return tag.toLowerCase().indexOf(q) !== -1;
      })
      .slice(0, 14);
  }

  function formatTagHtml(raw) {
    var p = parseTag(raw);
    if (!p.ok || p.isBare) return '<b>' + esc(raw) + '</b>';
    return esc(p.key) + ':<b>' + esc(p.value) + '</b>';
  }

  // HYB-03: Generic client-side differentiating tag ranker over already-returned page rows.
  // Zero extra backend requests, zero hardcoded domain keys.
  // Tiers: 0 = differs across same-name / same-testCaseId siblings on page
  //        1 = matches multi-value OR launch filter key (shows which OR branch matched)
  //        2 = varies across visible page (1 <= freq < N, sorted by discrimination balance)
  //        3 = constant across page (non-filter)
  //        4 = exact single-value active filter tag (folded from primary row chips, kept in tooltip)
  function rankDifferentiatingTags(rows, appliedQuery) {
    var resultMap = {};
    if (!rows || !rows.length) return resultMap;
    var n = rows.length;
    var app = appliedQuery || emptyQuery();

    var lattrKeyCounts = {};
    var appliedLattrSet = {};
    (app.lattr || []).forEach(function (t) {
      appliedLattrSet[t] = true;
      var p = parseTag(t);
      if (p.ok && !p.isBare) {
        lattrKeyCounts[p.key] = (lattrKeyCounts[p.key] || 0) + 1;
      }
    });

    var singleLaunchSet = {};
    var multiLaunchKeySet = {};
    (app.lattr || []).forEach(function (t) {
      var p = parseTag(t);
      if (p.ok && !p.isBare && lattrKeyCounts[p.key] > 1) {
        multiLaunchKeySet[p.key] = true;
      } else {
        singleLaunchSet[t] = true;
      }
    });

    var singleCaseSet = {};
    (app.iattr || []).forEach(function (t) {
      singleCaseSet[t] = true;
    });

    // Page-wide frequencies & sibling buckets (by exact name and exact non-null testCaseId)
    var launchFreq = {};
    var caseFreq = {};
    var byName = {};
    var byTcid = {};
    rows.forEach(function (r, idx) {
      var seenL = {};
      (r.launchAttrs || []).forEach(function (t) {
        if (!seenL[t]) { launchFreq[t] = (launchFreq[t] || 0) + 1; seenL[t] = true; }
      });
      var seenC = {};
      (r.itemAttrs || []).forEach(function (t) {
        if (!seenC[t]) { caseFreq[t] = (caseFreq[t] || 0) + 1; seenC[t] = true; }
      });
      if (r.name) {
        if (!byName[r.name]) byName[r.name] = [];
        byName[r.name].push(idx);
      }
      if (r.testCaseId) {
        if (!byTcid[r.testCaseId]) byTcid[r.testCaseId] = [];
        byTcid[r.testCaseId].push(idx);
      }
    });

    function scoreScope(row, scope, siblingIndices) {
      var rawList = scope === 'launch' ? (row.launchAttrs || []) : (row.itemAttrs || []);
      var freqMap = scope === 'launch' ? launchFreq : caseFreq;
      var singleSet = scope === 'launch' ? singleLaunchSet : singleCaseSet;
      var hasSiblings = siblingIndices.length > 1;
      var sibCounts = null;

      if (hasSiblings) {
        sibCounts = {};
        siblingIndices.forEach(function (sIdx) {
          var sList = scope === 'launch' ? (rows[sIdx].launchAttrs || []) : (rows[sIdx].itemAttrs || []);
          var seenS = {};
          sList.forEach(function (st) {
            if (!seenS[st]) { sibCounts[st] = (sibCounts[st] || 0) + 1; seenS[st] = true; }
          });
        });
      }

      var ranked = [];
      var folded = [];
      rawList.forEach(function (tag, origIdx) {
        if (singleSet[tag]) {
          folded.push(tag);
          return;
        }
        var p = parseTag(tag);
        var freq = freqMap[tag] || 1;
        var isOrMatch = Boolean(scope === 'launch' && p.ok && !p.isBare && multiLaunchKeySet[p.key] && appliedLattrSet[tag]);
        var isSiblingDiff = Boolean(hasSiblings && sibCounts && (sibCounts[tag] || 0) < siblingIndices.length);
        var tier;
        if (isSiblingDiff) tier = 0;
        else if (isOrMatch) tier = 1;
        else if (n > 1 && freq < n) tier = 2;
        else tier = 3;

        ranked.push({
          tag: tag,
          tier: tier,
          freq: freq,
          isOrMatch: isOrMatch,
          isSiblingDiff: isSiblingDiff,
          isBare: Boolean(p.ok && p.isBare),
          balance: n > 1 ? Math.abs((freq / n) - 0.35) : 0,
          origIdx: origIdx
        });
      });

      ranked.sort(function (a, b) {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (a.tier === 0 || a.tier === 2) {
          if (a.isOrMatch !== b.isOrMatch) return a.isOrMatch ? -1 : 1;
          var diffBal = a.balance - b.balance;
          if (Math.abs(diffBal) > 0.001) return diffBal;
          if (a.freq !== b.freq) return a.freq - b.freq;
        }
        return a.origIdx - b.origIdx;
      });

      return {
        ranked: ranked,
        rankedTags: ranked.map(function (x) { return x.tag; }),
        folded: folded,
        all: rawList.slice()
      };
    }

    rows.forEach(function (r, idx) {
      var sibSet = {};
      var sibList = [];
      var addSib = function (i) {
        if (!sibSet[i]) { sibSet[i] = true; sibList.push(i); }
      };
      addSib(idx);
      if (r.name && byName[r.name] && byName[r.name].length > 1) {
        byName[r.name].forEach(addSib);
      }
      if (r.testCaseId && byTcid[r.testCaseId] && byTcid[r.testCaseId].length > 1) {
        byTcid[r.testCaseId].forEach(addSib);
      }
      resultMap[r.launchId + ':' + r.itemId] = {
        launch: scoreScope(r, 'launch', sibList),
        case: scoreScope(r, 'case', sibList),
        siblingCount: sibList.length
      };
    });

    return resultMap;
  }

  // Diff chips between draft & applied queries so users clearly see Applied vs Pending Add vs Pending Remove
  function buildDiffChips(draft, applied, tr) {
    var chips = [];
    var app = applied || emptyQuery();

    // Statuses
    var allSt = ['FAILED', 'PASSED', 'SKIPPED', 'INTERRUPTED'];
    allSt.forEach(function (st) {
      var inD = draft.statuses.indexOf(st) !== -1;
      var inA = app.statuses.indexOf(st) !== -1;
      if (inD && inA) {
        chips.push({ kind: 'neutral', state: 'applied', type: 'status', val: st, label: tr.t('st.' + st) });
      } else if (inD && !inA) {
        chips.push({ kind: 'neutral', state: 'add', type: 'status', val: st, label: '+ ' + tr.t('st.' + st) });
      } else if (!inD && inA) {
        chips.push({ kind: 'neutral', state: 'remove', type: 'status', val: st, label: tr.t('st.' + st) });
      }
    });

    // Defects
    ['TO_INVESTIGATE', 'PRODUCT_BUG', 'AUTOMATION_BUG', 'SYSTEM_ISSUE'].forEach(function (df) {
      var shortMap = { TO_INVESTIGATE: 'TI', PRODUCT_BUG: 'PB', AUTOMATION_BUG: 'AB', SYSTEM_ISSUE: 'SI' };
      var inD = draft.defects.indexOf(df) !== -1;
      var inA = app.defects.indexOf(df) !== -1;
      if (inD && inA) chips.push({ kind: 'neutral', state: 'applied', type: 'defect', val: df, label: tr.t('flt.defect') + ': ' + shortMap[df] });
      else if (inD && !inA) chips.push({ kind: 'neutral', state: 'add', type: 'defect', val: df, label: '+ ' + shortMap[df] });
      else if (!inD && inA) chips.push({ kind: 'neutral', state: 'remove', type: 'defect', val: df, label: shortMap[df] });
    });

    // Explicit window
    if (draft.window !== '14d_auto') {
      var winLbl = draft.window === 'custom' && draft.dateFrom && draft.dateTo
        ? (draft.dateFrom + ' → ' + draft.dateTo)
        : tr.t('flt.win.' + draft.window);
      var wSame = applied && draft.window === app.window && draft.dateFrom === app.dateFrom && draft.dateTo === app.dateTo;
      chips.push({ kind: 'neutral', state: wSame ? 'applied' : 'add', type: 'window', val: draft.window, label: winLbl });
    } else if (applied && app.window !== '14d_auto') {
      chips.push({ kind: 'neutral', state: 'remove', type: 'window', val: app.window, label: tr.t('flt.win.' + app.window) });
    }

    // Launch name
    if (draft.launchName.trim()) {
      var lnSame = applied && draft.launchName.trim() === app.launchName.trim();
      chips.push({ kind: 'launch', state: lnSame ? 'applied' : 'add', type: 'launchName', val: draft.launchName.trim(), label: tr.t('flt.launchName') + ': “' + draft.launchName.trim() + '”' });
    } else if (applied && app.launchName.trim()) {
      chips.push({ kind: 'launch', state: 'remove', type: 'launchName', val: app.launchName.trim(), label: '“' + app.launchName.trim() + '”' });
    }

    // Include interrupted
    if (draft.includeInterrupted) {
      chips.push({ kind: 'launch', state: (applied && app.includeInterrupted) ? 'applied' : 'add', type: 'includeInterrupted', val: '1', label: '+ INTERRUPTED' });
    } else if (applied && app.includeInterrupted) {
      chips.push({ kind: 'launch', state: 'remove', type: 'includeInterrupted', val: '1', label: '+ INTERRUPTED' });
    }

    // Has retries
    if (draft.hasRetries) {
      chips.push({ kind: 'case', state: (applied && app.hasRetries) ? 'applied' : 'add', type: 'hasRetries', val: '1', label: tr.t('flt.hasRetries') });
    } else if (applied && app.hasRetries) {
      chips.push({ kind: 'case', state: 'remove', type: 'hasRetries', val: '1', label: tr.t('flt.hasRetries') });
    }

    // Launch tags (lattr)
    var seenL = {};
    draft.lattr.forEach(function (t) {
      seenL[t] = true;
      var inA = applied && app.lattr.indexOf(t) !== -1;
      chips.push({ kind: 'launch', state: inA ? 'applied' : 'add', type: 'lattr', val: t, rawTag: t });
    });
    if (applied) {
      app.lattr.forEach(function (t) {
        if (!seenL[t]) chips.push({ kind: 'launch', state: 'remove', type: 'lattr', val: t, rawTag: t });
      });
    }

    // Case tags (iattr)
    var seenI = {};
    draft.iattr.forEach(function (t) {
      seenI[t] = true;
      var inA = applied && app.iattr.indexOf(t) !== -1;
      chips.push({ kind: 'case', state: inA ? 'applied' : 'add', type: 'iattr', val: t, rawTag: t });
    });
    if (applied) {
      app.iattr.forEach(function (t) {
        if (!seenI[t]) chips.push({ kind: 'case', state: 'remove', type: 'iattr', val: t, rawTag: t });
      });
    }

    return chips;
  }

  function renderChipsHtml(chips, tr) {
    return chips.map(function (c) {
      var cls = 'tag-chip tag-chip--' + c.kind;
      if (c.state === 'add') cls += ' tag-chip--pending-add';
      if (c.state === 'remove') cls += ' tag-chip--pending-remove';
      var pip = '';
      if (c.kind === 'launch') pip = '<span class="tag-scope-pip">' + esc(tr.t('flt.scopeLaunch')) + '</span>';
      if (c.kind === 'case') pip = '<span class="tag-scope-pip">' + esc(tr.t('flt.scopeCase')) + '</span>';
      var txt = c.rawTag ? formatTagHtml(c.rawTag) : esc(c.label);
      var btn = c.state === 'remove'
        ? '<button type="button" class="tag-chip-x" data-chip-restore="' + esc(c.type) + '" data-chip-val="' + esc(c.val) + '" title="Restore" aria-label="Restore ' + esc(c.rawTag || c.label) + '">↺</button>'
        : '<button type="button" class="tag-chip-x" data-chip-remove="' + esc(c.type) + '" data-chip-val="' + esc(c.val) + '" title="Remove" aria-label="Remove ' + esc(c.rawTag || c.label) + '">×</button>';
      return '<span class="' + cls + '" data-chip-state="' + c.state + '">' + pip + '<span class="tag-chip-text">' + txt + '</span>' + btn + '</span>';
    }).join('');
  }

  // Render subtle 30px collapsible prototype harness bar
  function renderHarnessBar(activeOpt, state, tr) {
    var states = [
      'normal', 'slow', 'partial_cap', 'partial_launch_fail', 'path_d_unconfigured',
      'err_409_deleted', 'err_409_modified', 'path_d_operator',
      'err_429', 'err_410', 'err_504', 'err_502', 'err_403_revoked'
    ];
    var presets = [
      'pick', 'flagship', 'page3', 'heavy', 'longLog', 'tcid', 'empty', 'historical', 'long', 'interrupted', 'defaultEmpty'
    ];
    return '' +
      '<div class="proto-bar" data-testid="proto-harness-bar" role="region" aria-label="Mock prototype simulator controls">' +
        '<span class="proto-bar-tag">' + esc(tr.t('harness.tag')) + '</span>' +
        '<a class="proto-bar-link" href="./index.html">' + esc(tr.t('harness.hub')) + '</a>' +
        '<a class="proto-bar-link' + (activeOpt === 'V32' ? ' active' : '') + '" href="./option-hybrid-final.html">' + esc(tr.t('harness.v32')) + '</a>' +
        '<a class="proto-bar-link' + (activeOpt === 'A' ? ' active' : '') + '" href="./option-a-workspace-sheet.html">' + esc(tr.t('harness.optA')) + '</a>' +
        '<a class="proto-bar-link' + (activeOpt === 'B' ? ' active' : '') + '" href="./option-b-split-drawer.html">' + esc(tr.t('harness.optB')) + '</a>' +
        '<a class="proto-bar-link' + (activeOpt === 'C' ? ' active' : '') + '" href="./option-c-command-focus.html">' + esc(tr.t('harness.optC')) + '</a>' +
        '<span class="proto-bar-sep"></span>' +
        '<label for="proto-state-sel">' + esc(tr.t('harness.state')) + '</label>' +
        '<select id="proto-state-sel" data-testid="proto-state-select">' +
          states.map(function (s) {
            return '<option value="' + s + '"' + (state.simState === s ? ' selected' : '') + '>' + esc(tr.t('harness.state.' + s)) + '</option>';
          }).join('') +
        '</select>' +
        '<label for="proto-preset-sel">' + esc(tr.t('harness.preset')) + '</label>' +
        '<select id="proto-preset-sel" data-testid="proto-scenario-select">' +
          presets.map(function (p) {
            return '<option value="' + p + '">' + esc(tr.t('harness.preset.' + p)) + '</option>';
          }).join('') +
        '</select>' +
        '<button type="button" class="proto-bar-btn' + (state.noSuggestions ? ' on' : '') + '" data-testid="proto-nosuggest-toggle" aria-pressed="' + (state.noSuggestions ? 'true' : 'false') + '">' + esc(tr.t('harness.noSuggest')) + '</button>' +
        '<div class="proto-bar-right">' +
          '<span class="proto-ctx-ok" data-testid="ctx-integrity-badge"><span class="dot"></span>' + esc(tr.t('harness.ctxIntact')) + ' · #' + state.dashCtx.anchorLaunchId + '</span>' +
          '<button type="button" class="proto-bar-btn" data-testid="proto-open-search">' + esc(tr.t('harness.openSearch')) + '</button>' +
          '<button type="button" class="proto-bar-btn" data-testid="proto-harness-toggle" title="Collapse prototype bar">' + esc(tr.t('harness.hide')) + '</button>' +
        '</div>' +
      '</div>' +
      (!state.searchOpen
        ? '<button type="button" class="proto-restore-pill" data-testid="proto-harness-restore">' + esc(tr.t('harness.show')) + '</button>'
        : '');
  }

  // Render underlying live v0.5.7 Project Quality Intelligence Dashboard shell
  function renderDashboardShell(state, tr) {
    var proj = DATA.projects[state.project];
    var ctx = state.dashCtx;
    var qLocal = (state.localQ || '').trim();
    var qLower = qLocal.toLowerCase();
    var filteredDash = proj.dashboardRows.filter(function (r) {
      if (!qLower) return true;
      return r.name.toLowerCase().indexOf(qLower) !== -1 ||
        r.testCaseId.toLowerCase().indexOf(qLower) !== -1 ||
        r.component.toLowerCase().indexOf(qLower) !== -1;
    });

    var navItems = [
      { id: 'overview', label: tr.t('dash.nav.overview') },
      { id: 'failures', label: tr.t('dash.nav.failures'), count: ctx.failCount, alert: ctx.failCount > 0 },
      { id: 'compare', label: tr.t('dash.nav.compare') },
      { id: 'stability', label: tr.t('dash.nav.stability'), count: ctx.diagCount }
    ];

    // Unique group facet counts for realistic left rail
    var groupCounts = {};
    proj.dashboardRows.forEach(function (r) {
      groupCounts[r.component] = (groupCounts[r.component] || 0) + 1;
    });

    var popLabel = qLocal ? tr.t('dash.pop.withQuery', { q: qLocal }) : tr.t('dash.pop.action');

    return '' +
      '<header class="pj-topbar">' +
        '<div class="pj-shell pj-topbar-inner">' +
          '<div class="pj-brand-crumb">' +
            '<span class="pj-brand-mark">' + ICONS.brand + '</span>' +
            '<span class="pj-crumb-link">' + esc(tr.t('dash.portfolio')) + '</span>' +
            '<span class="pj-crumb-sep">/</span>' +
            '<select class="pj-select bold" data-testid="pj-project-select" aria-label="Project">' +
              DATA.projectOrder.map(function (pk) {
                return '<option value="' + pk + '"' + (pk === state.project ? ' selected' : '') + '>' + esc(pk) + '</option>';
              }).join('') +
            '</select>' +
            '<span class="pj-project-tag">' + esc(tr.t('dash.qi')) + '</span>' +
          '</div>' +
          '<nav class="pj-mode-nav" aria-label="Project workspaces">' +
            navItems.map(function (n) {
              var badge = n.count !== undefined ? '<span class="pj-tab-count' + (n.alert ? ' alert' : '') + '">' + n.count + '</span>' : '';
              return '<button type="button" class="pj-mode-tab" data-dash-mode="' + n.id + '"' + (ctx.workspace === n.id ? ' aria-current="page"' : '') + '>' + esc(n.label) + badge + '</button>';
            }).join('') +
          '</nav>' +
          '<div class="pj-topbar-right">' +
            '<a class="pj-icon-btn" href="#rp-mock/' + esc(state.project) + '" onclick="return false">' + esc(tr.t('dash.rp')) + ' ↗</a>' +
            '<select class="pj-select" data-testid="pj-locale-select" aria-label="Language">' +
              '<option value="en"' + (state.locale === 'en' ? ' selected' : '') + '>English (UK)</option>' +
              '<option value="zh-CN"' + (state.locale === 'zh-CN' ? ' selected' : '') + '>简体中文</option>' +
              '<option value="zh-TW"' + (state.locale === 'zh-TW' ? ' selected' : '') + '>繁體中文</option>' +
            '</select>' +
            '<button type="button" class="pj-icon-btn" data-testid="pj-theme-toggle" aria-label="Toggle theme" title="Toggle light/dark theme">' +
              (state.theme === 'dark' ? ICONS.sun : ICONS.moon) +
            '</button>' +
          '</div>' +
        '</div>' +
      '</header>' +
      '<div class="pj-context-bar">' +
        '<div class="pj-shell pj-context-row">' +
          '<div class="pj-ctx-group">' +
            '<span class="pj-ctx-label">' + esc(tr.t('dash.scope')) + '</span>' +
            '<select class="pj-select" data-testid="pj-scope-select">' +
              proj.scopes.map(function (sc) {
                return '<option value="' + esc(sc) + '"' + (sc === ctx.scope ? ' selected' : '') + '>' + esc(sc) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<span class="pj-ctx-divider"></span>' +
          '<div class="pj-ctx-group">' +
            '<span class="pj-ctx-label">' + esc(tr.t('dash.window')) + '</span>' +
            '<select class="pj-select" data-testid="pj-window-select">' +
              '<option value="7d"' + (ctx.window === '7d' ? ' selected' : '') + '>' + esc(tr.t('flt.win.7d')) + '</option>' +
              '<option value="14d"' + (ctx.window === '14d' ? ' selected' : '') + '>' + esc(tr.t('flt.win.14d')) + '</option>' +
              '<option value="30d"' + (ctx.window === '30d' ? ' selected' : '') + '>' + esc(tr.t('flt.win.30d')) + '</option>' +
            '</select>' +
          '</div>' +
          '<div class="pj-ctx-group">' +
            '<span class="pj-ctx-label">' + esc(tr.t('dash.groupBy')) + '</span>' +
            '<select class="pj-select" aria-label="Group by"><option selected>' + esc(ctx.groupBy) + '</option></select>' +
          '</div>' +
          '<div class="pj-ctx-tools">' +
            '<div class="pj-search-wrap">' +
              '<div class="pj-ctx-search">' +
                '<span style="color:var(--ink-3);display:inline-flex">' + ICONS.search + '</span>' +
                '<input id="pj-global-search" data-testid="pj-global-search" type="search" value="' + esc(state.localQ) + '" placeholder="' + esc(tr.t('dash.searchPlaceholder')) + '" aria-label="' + esc(tr.t('dash.searchAria')) + '" autocomplete="off" />' +
                '<kbd class="pj-kbd" aria-hidden="true">/</kbd>' +
                '<button type="button" class="pj-cross-split-btn" data-testid="pj-open-cross-search-btn" title="' + esc(tr.t('dash.crossBtnTitle')) + '" aria-label="' + esc(tr.t('dash.pop.action')) + '">' + ICONS.crossLayers + '</button>' +
              '</div>' +
              '<div class="pj-search-popover' + (state.dashPopOpen ? ' open' : '') + '" data-testid="pj-search-popover" role="region" aria-label="Cross-launch search">' +
                '<button type="button" class="pj-search-pop-action" data-action="open-cross-from-pop">' +
                  '<span style="display:inline-flex;align-items:center;gap:6px">' + ICONS.crossLayers + '<span>' + esc(popLabel) + '</span></span>' +
                  '<kbd class="pj-kbd">⇧↵</kbd>' +
                '</button>' +
                '<div class="pj-search-pop-note">' + esc(tr.t('dash.pop.note')) + '</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="pj-select" style="background-image:none;padding-right:9px;display:inline-flex;align-items:center;gap:5px" data-testid="pj-density-toggle" title="Toggle table density">' +
              ICONS.density + '<span>' + esc(tr.t('dash.density.' + state.density)) + '</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<main class="pj-shell pj-main" id="pj-main" tabindex="-1">' +
        '<aside class="pj-card pj-facets-card" aria-label="' + esc(tr.t('dash.facets')) + '">' +
          '<h3>' + esc(tr.t('dash.facets')) + '</h3>' +
          '<div class="pj-facet-grp">' +
            '<div class="pj-facet-grp-h"><span>' + esc(tr.t('dash.col.group')) + '</span><span>' + esc(tr.t('dash.facet.shared')) + '</span></div>' +
            Object.keys(groupCounts).map(function (g) {
              return '<div class="pj-facet-item"><label><input type="checkbox" disabled /> <span class="wrap-token">' + esc(g) + '</span></label><span class="mono" style="font-size:11px;color:var(--ink-3)">' + groupCounts[g] + '</span></div>';
            }).join('') +
          '</div>' +
        '</aside>' +
        '<section class="pj-card">' +
          '<div class="pj-dash-table-head">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
              '<strong>' + esc(tr.t('dash.nav.' + ctx.workspace)) + '</strong>' +
              '<span class="pj-anchor-badge">' + esc(tr.t('dash.anchorLabel', { id: ctx.anchorLaunchId })) + '</span>' +
              '<span class="meta-badge">' + esc(tr.t('dash.baseLabel', { id: ctx.baselineLaunchId })) + '</span>' +
              '<span class="meta-badge">' + esc(tr.t('dash.projectKind.' + proj.kind)) + '</span>' +
            '</div>' +
            '<span style="color:var(--ink-3)">' + esc(tr.t('dash.showingLocal', { n: filteredDash.length, total: proj.dashboardRows.length })) + '</span>' +
          '</div>' +
          (filteredDash.length === 0
            ? '<div class="pj-dash-empty">' +
                '<p style="font-weight:620;margin:0 0 4px">' + esc(tr.t('dash.zeroLocalTitle', { id: ctx.anchorLaunchId })) + '</p>' +
                '<p style="font-size:12px;color:var(--ink-3);margin:0 0 12px">' + esc(tr.t('dash.zeroLocalSub', { q: qLocal })) + '</p>' +
                '<div style="display:inline-flex;gap:8px;flex-wrap:wrap;justify-content:center">' +
                  '<button type="button" class="btn btn--primary" data-testid="pj-zero-match-cta" data-action="open-cross-from-zero">' + ICONS.crossLayers + ' ' + esc(tr.t('dash.zeroLocalCta', { q: qLocal })) + '</button>' +
                  '<button type="button" class="btn" data-action="clear-local-q">' + esc(tr.t('dash.clearLocal')) + '</button>' +
                '</div>' +
              '</div>'
            : '<table class="pj-dash-table" data-testid="pj-dashboard-rows">' +
                '<thead><tr>' +
                  '<th style="width:48%">' + esc(tr.t('dash.col.scenario')) + '</th>' +
                  '<th style="width:12%">' + esc(tr.t('dash.col.status')) + '</th>' +
                  '<th style="width:18%">' + esc(tr.t('dash.col.group')) + '</th>' +
                  '<th style="width:8%">' + esc(tr.t('dash.col.layer')) + '</th>' +
                  '<th style="width:6%">' + esc(tr.t('dash.col.priority')) + '</th>' +
                  '<th style="width:8%;text-align:right">' + esc(tr.t('dash.col.duration')) + '</th>' +
                '</tr></thead>' +
                '<tbody>' +
                  filteredDash.map(function (r) {
                    return '<tr>' +
                      '<td><div style="font-weight:580" class="wrap-token">' + esc(r.name) + '</div><div class="mono" style="font-size:10.5px;color:var(--ink-3)">' + esc(r.testCaseId) + '</div></td>' +
                      '<td><span class="status-pill ' + r.status + '">' + esc(tr.t('st.' + r.status)) + '</span></td>' +
                      '<td style="color:var(--ink-2)">' + esc(r.component) + '</td>' +
                      '<td class="mono" style="font-size:11px;color:var(--ink-3)">' + esc(r.layer) + '</td>' +
                      '<td class="mono" style="font-size:11px;color:var(--ink-2)">' + esc(r.prio) + '</td>' +
                      '<td class="mono" style="text-align:right;font-size:11.5px;color:var(--ink-2)">' + esc(r.duration) + '</td>' +
                    '</tr>';
                  }).join('') +
                '</tbody>' +
              '</table>'
          ) +
        '</section>' +
      '</main>';
  }

  // Render frozen Dashboard context strip inside search (hosts inline V3 bar restore pill when collapsed — DEF-UX-005)
  function renderContextStrip(state, tr) {
    var ctx = state.dashCtx;
    var localLabel = state.localQ.trim() ? ('“' + state.localQ.trim() + '”') : tr.t('ctx.localNone');
    return '' +
      '<div class="fte-ctx-strip" data-testid="fte-context-strip">' +
        '<span class="fte-ctx-strip-lock">' + ICONS.lock + ' ' + esc(tr.t('ctx.locked')) + '</span>' +
        '<span aria-hidden="true">·</span>' +
        '<span class="fte-ctx-strip-vals">' +
          esc(tr.t('ctx.summary', {
            project: state.project,
            workspace: tr.t('dash.nav.' + ctx.workspace),
            scope: ctx.scope,
            anchor: ctx.anchorLaunchId,
            base: ctx.baselineLaunchId,
            local: localLabel
          })) +
        '</span>' +
        (state.harnessCollapsed
          ? '<button type="button" class="proto-restore-inline" style="margin-left:auto" data-testid="proto-harness-restore">' + esc(tr.t('harness.show')) + '</button>'
          : '') +
      '</div>';
  }

  // Render summary + honest coverage badge across canonical 5 totalAccuracy states (DIV-02 + DEF-UX-012c)
  function renderSummaryText(res, tr) {
    if (!res) {
      return { text: tr.t('sum.noQuery'), badgeHtml: '' };
    }
    var launchWord = tr.t(res.coveredLaunches === 1 ? 'sum.launchOne' : 'sum.launchOther');
    var candLaunchWord = tr.t(res.candidateLaunches === 1 ? 'sum.launchOne' : 'sum.launchOther');
    var execWord = tr.t(res.total === 1 ? 'sum.execOne' : 'sum.execOther');
    var badgeHtml = '';
    var text = '';

    if (res.totalKind === 'upper_bound' && res.upperBoundTotalElements !== null) {
      if (res.pathKind === 'strategy_a_plus') {
        text = tr.t('sum.upperBoundPage', {
          from: res.fromIndex,
          to: res.toIndex,
          upper: res.upperBoundTotalElements,
          launches: res.coveredLaunches,
          launchWord: launchWord
        });
      } else {
        text = tr.t('sum.upperBoundBounded', {
          from: res.fromIndex,
          to: res.toIndex,
          upper: res.upperBoundTotalElements,
          covered: res.coveredLaunches,
          candidates: res.candidateLaunches,
          launchWord: candLaunchWord
        });
      }
      badgeHtml += '<span class="meta-badge cov-unknown" data-testid="fte-coverage-badge" data-accuracy="upper_bound" title="' + esc(tr.t('cov.upperBoundTip', { upper: res.upperBoundTotalElements })) + '">' + esc(tr.t('cov.upperBound', { upper: res.upperBoundTotalElements })) + '</span>';
    } else if (res.totalKind === 'unknown') {
      if (res.pathKind === 'strategy_a_plus') {
        text = tr.t('sum.unknownPage', { from: res.fromIndex, to: res.toIndex, atLeast: res.atLeast, launches: res.coveredLaunches, launchWord: launchWord });
      } else {
        text = tr.t('sum.unknownBounded', { from: res.fromIndex, to: res.toIndex, covered: res.coveredLaunches, candidates: res.candidateLaunches, launchWord: candLaunchWord });
      }
      badgeHtml += '<span class="meta-badge cov-unknown" data-testid="fte-coverage-badge" data-accuracy="unknown" title="' + esc(tr.t('cov.unknownTip')) + '">' + esc(tr.t('cov.unknown')) + '</span>';
    } else if (res.totalKind === 'partial_coverage') {
      text = tr.t('sum.unknownBounded', { from: res.fromIndex, to: res.toIndex, covered: res.coveredLaunches, candidates: res.candidateLaunches, launchWord: candLaunchWord });
      badgeHtml += '<span class="meta-badge cov-partial" data-testid="fte-coverage-badge" data-accuracy="partial_coverage">' + esc(tr.t('cov.partialIncomplete')) + '</span>';
    } else if (res.requiresPostFilter && !res.hasNext && res.page > 1) {
      text = tr.t('sum.unknownEnd', { from: res.fromIndex, to: res.toIndex, total: res.total, launches: res.coveredLaunches, launchWord: launchWord });
      badgeHtml += '<span class="meta-badge ' + (res.pathKind === 'strategy_a_plus' ? 'cov-exact' : 'cov-partial') + '" data-testid="fte-coverage-badge" data-accuracy="' + esc(res.totalKind) + '">' + esc(tr.t(res.pathKind === 'strategy_a_plus' ? 'cov.exact' : 'cov.exactWithinBounds')) + '</span>';
    } else if (res.pathKind !== 'strategy_a_plus') {
      text = tr.t('sum.exactBounded', { total: res.total, execWord: execWord, covered: res.coveredLaunches, candidates: res.candidateLaunches, launchWord: candLaunchWord });
      badgeHtml += '<span class="meta-badge cov-partial" data-testid="fte-coverage-badge" data-accuracy="exact_within_bounds">' + esc(tr.t('cov.exactWithinBounds')) + '</span>';
    } else {
      text = tr.t('sum.exact', { total: res.total, execWord: execWord, launches: res.coveredLaunches, launchWord: launchWord });
      badgeHtml += '<span class="meta-badge cov-exact" data-testid="fte-coverage-badge" data-accuracy="exact">' + esc(tr.t('cov.exact')) + '</span>';
    }

    if (res.pathKind === 'strategy_a_plus_capped') {
      badgeHtml += ' <span class="meta-badge cov-partial">' + esc(tr.t('cov.partial', { covered: res.coveredLaunches, candidates: res.candidateLaunches })) + '</span>';
    } else if (res.pathKind.indexOf('path_d') === 0 && res.pathKind !== 'path_d_partial_fail') {
      badgeHtml += ' <span class="meta-badge cov-partial">' + esc(tr.t('cov.bounded', { covered: res.coveredLaunches })) + '</span>';
    }
    return { text: text, badgeHtml: badgeHtml };
  }

  // Render honest non-destructive notice banner (always preserves prior table!)
  function renderNoticeBanner(state, tr) {
    var err = state.bannerError;
    if (err) {
      if (err.kind === 'err_429') {
        var wait = state.retryCountdown > 0;
        return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="alert">' +
          '<div class="fte-notice-body">' + ICONS.warn + ' <strong>' + esc(tr.t('notice.429Title')) + '</strong> <span>' + esc(tr.t('notice.429Body')) + '</span></div>' +
          '<div class="fte-notice-actions">' +
            '<button type="button" class="btn btn--sm btn--primary" data-testid="fte-retry-btn" data-action="retry-search"' + (wait ? ' disabled' : '') + '>' +
              esc(wait ? tr.t('notice.retryIn', { s: state.retryCountdown }) : tr.t('notice.retryNow')) +
            '</button>' +
          '</div>' +
        '</div>';
      }
      if (err.kind === 'err_409_deleted' || err.kind === 'err_409_modified') {
        var msgKey = err.kind === 'err_409_deleted' ? 'notice.409Deleted' : 'notice.409Modified';
        return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="alert">' +
          '<div class="fte-notice-body">' + ICONS.warn + ' <span>' + esc(tr.t(msgKey)) + '</span></div>' +
          '<div class="fte-notice-actions">' +
            '<button type="button" class="btn btn--sm btn--primary" data-testid="fte-optin-fallback-btn" data-action="optin-bounded-18">' + esc(tr.t('notice.runBounded18')) + '</button>' +
          '</div>' +
        '</div>';
      }
      if (err.kind === 'err_410') {
        return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="alert">' +
          '<div class="fte-notice-body">' + ICONS.warn + ' <strong>' + esc(tr.t('notice.410Title')) + '</strong> <span>' + esc(tr.t('notice.410Body')) + '</span></div>' +
          '<div class="fte-notice-actions">' +
            '<button type="button" class="btn btn--sm btn--primary" data-testid="fte-refresh-session-btn" data-action="refresh-session">' + esc(tr.t('notice.refreshSearch')) + '</button>' +
          '</div>' +
        '</div>';
      }
      if (err.kind === 'err_504' || err.kind === 'err_502') {
        return '<div class="fte-notice fte-notice--danger" data-testid="fte-notice-banner" role="alert">' +
          '<div class="fte-notice-body">' + ICONS.warn + ' <span>' + esc(tr.t(err.kind === 'err_504' ? 'notice.504' : 'notice.502')) + '</span></div>' +
          '<div class="fte-notice-actions">' +
            '<button type="button" class="btn btn--sm" data-testid="fte-retry-btn" data-action="retry-search">' + esc(tr.t('notice.retryNow')) + '</button>' +
          '</div>' +
        '</div>';
      }
      if (err.kind === 'cancelled') {
        return '<div class="fte-notice fte-notice--info" data-testid="fte-notice-banner" role="status">' +
          '<div class="fte-notice-body"><span>' + esc(tr.t('fte.cancelled')) + '</span></div>' +
          '<div class="fte-notice-actions"><button type="button" class="btn btn--xs btn--ghost" data-action="dismiss-banner">×</button></div>' +
        '</div>';
      }
    }

    var res = state.result;
    if (!res) return '';
    if (res.sessionExpiredHint) {
      return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="status">' +
        '<div class="fte-notice-body">' + ICONS.warn + ' <strong>' + esc(tr.t('notice.410Title')) + '</strong> <span>' + esc(tr.t('notice.410Body')) + '</span></div>' +
        '<div class="fte-notice-actions"><button type="button" class="btn btn--sm btn--primary" data-testid="fte-refresh-session-btn" data-action="refresh-session">' + esc(tr.t('notice.refreshSearch')) + '</button></div>' +
      '</div>';
    }
    if (res.noticeKind === 'partial_cap') {
      return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="status">' +
        '<div class="fte-notice-body">' + ICONS.warn + ' <span>' + esc(tr.t('notice.partialCap', { covered: res.coveredLaunches, candidates: res.candidateLaunches })) + '</span></div>' +
      '</div>';
    }
    if (res.noticeKind === 'partial_launch_fail') {
      return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="status">' +
        '<div class="fte-notice-body">' + ICONS.warn + ' <span>' + esc(tr.t('notice.partialLaunchFail')) + '</span></div>' +
      '</div>';
    }
    if (res.noticeKind === 'path_d_unconfigured') {
      return '<div class="fte-notice fte-notice--info" data-testid="fte-notice-banner" role="status">' +
        '<div class="fte-notice-body"><span>' + esc(tr.t('notice.pathDUnconfigured', { covered: res.coveredLaunches, candidates: res.candidateLaunches })) + '</span></div>' +
      '</div>';
    }
    if (res.noticeKind === 'path_d_operator') {
      return '<div class="fte-notice fte-notice--warn" data-testid="fte-notice-banner" role="status">' +
        '<div class="fte-notice-body">' + ICONS.warn + ' <span>' + esc(tr.t('notice.pathDOperator', { covered: res.coveredLaunches, candidates: res.candidateLaunches })) + '</span></div>' +
      '</div>';
    }
    if (res.noticeKind === 'path_d_opt_in') {
      return '<div class="fte-notice fte-notice--info" data-testid="fte-notice-banner" role="status">' +
        '<div class="fte-notice-body"><span>' + esc(tr.t('notice.pathDOptIn', { covered: res.coveredLaunches, candidates: res.candidateLaunches })) + '</span></div>' +
      '</div>';
    }
    return '';
  }

  // Render inline row micro-tags on strict separated nowrap lines (DEF-UX-008: zero +NL wrap onto Case line!)
  function renderRowMicroTags(item, tr, maxLaunch, maxCase) {
    maxLaunch = maxLaunch || 1;
    maxCase = maxCase || 1;
    var lPip = tr.t('flt.scopeLaunchShort');
    var cPip = tr.t('flt.scopeCaseShort');
    var lParts = [];
    var lShow = item.launchAttrs.slice(0, maxLaunch);
    var lMore = item.launchAttrs.length - lShow.length;
    lShow.forEach(function (tag) {
      lParts.push('<span class="row-tag launch" title="' + esc(tr.t('flt.scopeLaunch') + ' · ' + tag) + '"><em>' + esc(lPip) + '</em><span class="row-tag-txt">' + esc(tag) + '</span></span>');
    });
    if (lMore > 0) lParts.push('<span class="row-tag more" title="' + esc(item.launchAttrs.slice(maxLaunch).join(', ')) + '">+' + lMore + esc(lPip) + '</span>');

    var cParts = [];
    var cShow = item.itemAttrs.slice(0, maxCase);
    var cMore = item.itemAttrs.length - cShow.length;
    cShow.forEach(function (tag) {
      cParts.push('<span class="row-tag case" title="' + esc(tr.t('flt.scopeCase') + ' · ' + tag) + '"><em>' + esc(cPip) + '</em><span class="row-tag-txt">' + esc(tag) + '</span></span>');
    });
    if (cMore > 0) cParts.push('<span class="row-tag more" title="' + esc(item.itemAttrs.slice(maxCase).join(', ')) + '">+' + cMore + esc(cPip) + '</span>');

    return '<div class="row-tag-lines">' +
      (lParts.length ? '<div class="row-tag-line launch-line">' + lParts.join('') + '</div>' : '') +
      (cParts.length ? '<div class="row-tag-line case-line">' + cParts.join('') + '</div>' : '') +
    '</div>';
  }

  function renderExclusionBadge(item, tr) {
    if (!item.excludedFromDashboard || !item.exclusionReason) return '';
    var cls = item.exclusionReason === 'interrupted' ? 'meta-badge interrupted' : 'meta-badge excl';
    return '<span class="' + cls + '" title="' + esc(tr.t('row.outsideDash')) + '">' + esc(tr.t('row.excl.' + item.exclusionReason)) + '</span>';
  }

  // Render Evidence Inspector Body (single-column for slide-over/split, two-column optional for Option C sub-view)
  function renderInspectorContent(detail, dashCtx, tr, twoCol) {
    var item = detail.item;
    var logsHtml = item.logs && item.logs.length > 0
      ? item.logs.map(function (lg) {
          return '<div class="insp-log-line ' + esc(lg.level) + '">[' + esc(lg.level) + '] ' + esc(lg.offset) + '  ' + esc(lg.msg) + '</div>';
        }).join('')
      : '<div class="insp-log-line INFO">' + esc(tr.t('insp.noLogs')) + '</div>';

    var exclHtml = item.excludedFromDashboard && item.exclusionReason
      ? '<div class="insp-box stale" style="margin-bottom:12px">' +
          '<div class="insp-section-h" style="color:var(--stale);margin-bottom:3px">' + esc(tr.t('insp.exclBannerTitle')) + '</div>' +
          '<div style="font-size:12px;color:var(--ink-2)">' + esc(tr.t('insp.exclBanner.' + item.exclusionReason, { rank: item.cohortRank })) + '</div>' +
        '</div>'
      : '';

    var statusCard = '' +
      '<div class="insp-box ' + (detail.ambiguousSiblings.length > 1 ? 'warn' : 'wash') + '">' +
        '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
          '<span class="status-pill ' + item.status + '">' + esc(tr.t('st.' + item.status)) + '</span>' +
          (item.defect ? '<span class="def-tag ' + item.defect.code + '">' + esc(item.defect.short + ' · ' + item.defect.label) + '</span>' : '') +
          (item.hasRetries ? '<span class="meta-badge">' + esc(tr.t('row.retries', { n: item.attemptCount })) + '</span>' : '') +
          (item.launchShape === 'shared_system_launch' ? '<span class="meta-badge">' + esc(tr.t('row.sharedLaunch')) + '</span>' : '') +
        '</div>' +
        '<div class="insp-kv-grid num">' +
          '<div class="insp-kv"><span>' + esc(tr.t('insp.finalDur')) + '</span><strong class="mono">' + esc(tr.fmtDuration(item.finalDurationMs)) + '</strong></div>' +
          '<div class="insp-kv"><span>' + esc(tr.t('insp.cumulDur')) + '</span><strong class="mono">' + esc(tr.fmtDuration(item.cumulativeDurationMs)) + '</strong></div>' +
          '<div class="insp-kv"><span>' + esc(tr.t('insp.retryOverhead')) + '</span><strong class="mono">' + esc(tr.fmtDuration(item.retryOverheadMs)) + '</strong></div>' +
        '</div>' +
      '</div>';

    var retriesCard = item.retries.length > 0
      ? '<div class="insp-box">' +
          '<div class="insp-section-h">' + esc(tr.t('insp.retriesTitle', { n: item.attemptCount })) + '</div>' +
          item.retries.map(function (r, idx) {
            return '<div class="insp-attempt-row">' +
              '<span class="mono">' + esc(tr.t('insp.attempt', { n: idx + 1 })) + ' · <span class="status-pill ' + r.status + '">' + esc(tr.t('st.' + r.status)) + '</span></span>' +
              '<span class="mono" style="color:var(--ink-3)">' + esc(tr.fmtDuration(r.durationMs)) + '</span>' +
            '</div>';
          }).join('') +
          '<div class="insp-attempt-row" style="font-weight:630">' +
            '<span class="mono">' + esc(tr.t('insp.attempt', { n: item.attemptCount })) + ' (' + esc(tr.t('insp.finalAttempt')) + ') · <span class="status-pill ' + item.status + '">' + esc(tr.t('st.' + item.status)) + '</span></span>' +
            '<span class="mono">' + esc(tr.fmtDuration(item.finalDurationMs)) + '</span>' +
          '</div>' +
        '</div>'
      : '';

    var ambigCard = detail.ambiguousSiblings.length > 1
      ? '<div class="insp-box warn">' +
          '<div class="insp-section-h" style="color:var(--attention)">' + esc(tr.t('insp.ambigTitle', { n: detail.ambiguousSiblings.length, launchId: item.launchId })) + '</div>' +
          detail.ambiguousSiblings.map(function (sib) {
            var isCur = sib.itemId === item.itemId;
            return '<div class="insp-attempt-row">' +
              '<span class="mono">' +
                (isCur ? '<strong>● #' + sib.itemId + '</strong>' : '#' + sib.itemId) +
                (sib.paramsLabel ? ' [' + esc(sib.paramsLabel) + ']' : '') +
                ' · ' + esc(tr.t('st.' + sib.status)) +
                (sib.unavailable ? ' · <em>(' + esc(sib.unavailable) + ')</em>' : '') +
              '</span>' +
              '<span class="mono" style="color:var(--ink-3)">' + esc(tr.fmtDuration(sib.finalDurationMs)) + '</span>' +
            '</div>';
          }).join('') +
          '<div style="font-size:11px;color:var(--attention);margin-top:6px">' + esc(tr.t('insp.ambigNote')) + '</div>' +
        '</div>'
      : '';

    var tagsBlock = '' +
      '<div class="insp-box">' +
        '<div class="insp-section-h">' + esc(tr.t('insp.caseTagsTitle')) + '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px">' +
          (item.itemAttrs.length > 0
            ? item.itemAttrs.map(function (t) {
                return '<span class="tag-chip tag-chip--case"><span class="tag-scope-pip">' + esc(tr.t('flt.scopeCase')) + '</span><span class="tag-chip-text">' + formatTagHtml(t) + '</span></span>';
              }).join('')
            : '<span style="font-size:11.5px;color:var(--ink-3)">' + esc(tr.t('insp.noCaseTags')) + '</span>') +
        '</div>' +
        '<div class="insp-section-h">' + esc(tr.t('insp.launchTagsTitle', { launchId: item.launchId, name: item.launchName })) + '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">' +
          item.launchAttrs.map(function (t) {
            return '<span class="tag-chip tag-chip--launch"><span class="tag-scope-pip">' + esc(tr.t('flt.scopeLaunch')) + '</span><span class="tag-chip-text">' + formatTagHtml(t) + '</span></span>';
          }).join('') +
        '</div>' +
        '<div style="font-size:11px;color:var(--ink-3);padding-top:6px;border-top:1px solid var(--line)" class="wrap-token">' +
          '<strong>' + esc(tr.t('insp.suite')) + ':</strong> ' + esc(item.suitePath) +
        '</div>' +
      '</div>';

    var logsBlock = '' +
      '<div>' +
        '<div class="insp-section-h">' +
          '<span>' + esc(tr.t('insp.logsTitle')) + '</span>' +
          (item.logs && item.logs.length > 0 ? '<button type="button" class="btn btn--xs" data-action="copy-logs">' + esc(tr.t('insp.copyLogs')) + '</button>' : '') +
        '</div>' +
        '<div class="insp-log-box" tabindex="0">' + logsHtml + '</div>' +
      '</div>';

    var actionsBlock = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px">' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
          '<a class="btn btn--primary" data-testid="fte-inspector-rp-link" href="' + esc(detail.rpItemUrl) + '" onclick="return false">' + esc(tr.t('insp.openItemRp')) + '</a>' +
          '<a class="btn" href="' + esc(detail.rpLaunchUrl) + '" onclick="return false">' + esc(tr.t('insp.openLaunchRp', { id: item.launchId })) + '</a>' +
        '</div>' +
        '<span style="font-size:11px;color:var(--green);display:inline-flex;align-items:center;gap:4px">' + ICONS.lock + ' ' + esc(tr.t('insp.dashboardSafe', { anchor: dashCtx.anchorLaunchId })) + '</span>' +
      '</div>';

    var idMeta = '' +
      '<div class="insp-meta-row" data-testid="fte-inspector-identity">' +
        '<span class="insp-meta-chip"><em>project</em><span class="mono">' + esc(item.project) + '</span></span>' +
        '<span class="insp-meta-chip"><em>launchId</em><span class="mono">#' + item.launchId + '</span></span>' +
        '<span class="insp-meta-chip"><em>itemId</em><span class="mono">#' + item.itemId + '</span></span>' +
        '<span class="insp-meta-chip"><em>testCaseId</em><span class="mono">' + esc(item.testCaseId || tr.t('row.noTcid')) + '</span></span>' +
        '<span class="insp-meta-chip"><em>executed</em><span class="mono">' + esc(tr.fmtDateTime(item.startTime)) + ' UTC</span></span>' +
        '<span class="insp-meta-chip"><em>codeRef</em><span class="mono">' + esc(item.codeRef) + '</span></span>' +
      '</div>';

    var titleBlock = '' +
      '<div class="insp-eyebrow">' + esc(tr.t('insp.eyebrow', { launchId: item.launchId })) + ' · ' + esc(item.launchName) + '</div>' +
      '<h3 class="insp-title" id="fte-insp-heading" data-testid="fte-inspector-title" tabindex="-1">' +
        esc(item.name) +
        (item.paramsLabel ? ' <span class="mono" style="font-size:13px;font-weight:500;color:var(--ink-3)">[' + esc(item.paramsLabel) + ']</span>' : '') +
      '</h3>' +
      idMeta;

    if (twoCol) {
      return '' +
        '<div style="margin-bottom:14px">' + titleBlock + '</div>' +
        exclHtml +
        '<div class="optc-detail-grid">' +
          '<div style="display:flex;flex-direction:column;gap:12px;min-width:0">' +
            statusCard +
            logsBlock +
            retriesCard +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:12px;min-width:0">' +
            tagsBlock +
            ambigCard +
            actionsBlock +
          '</div>' +
        '</div>';
    }

    var omitFoot = Boolean(arguments[4]);
    return '' +
      '<div style="display:flex;flex-direction:column;gap:11px">' +
        '<div>' + titleBlock + '</div>' +
        exclHtml +
        statusCard +
        tagsBlock +
        ambigCard +
        retriesCard +
        logsBlock +
        (omitFoot ? '' : actionsBlock) +
      '</div>';
  }

  function renderInspectorFooter(detail, dashCtx, tr) {
    var item = detail.item;
    return '' +
      '<footer class="insp-sticky-foot">' +
        '<div style="display:flex;gap:7px;flex-wrap:wrap">' +
          '<a class="btn btn--sm btn--primary" data-testid="fte-inspector-rp-link" href="' + esc(detail.rpItemUrl) + '" onclick="return false">' + esc(tr.t('insp.openItemRp')) + '</a>' +
          '<a class="btn btn--sm" href="' + esc(detail.rpLaunchUrl) + '" onclick="return false">' + esc(tr.t('insp.openLaunchRp', { id: item.launchId })) + '</a>' +
        '</div>' +
        '<span style="font-size:10.5px;color:var(--green);display:inline-flex;align-items:center;gap:4px">' + ICONS.lock + ' ' + esc(tr.t('insp.dashboardSafe', { anchor: dashCtx.anchorLaunchId })) + '</span>' +
      '</footer>';
  }

  // Inline unavailable row notice when ↑ Prev / ↓ Next hits a 404/403/unavailable row (DEF-UX-007)
  function renderInspectorStepError(state, tr) {
    var se = state.inspectorStepError;
    if (!se) return '';
    var canSkipNext = state.result && se.idxOnPage < state.result.rows.length - 1;
    var canSkipPrev = state.result && se.idxOnPage > 0;
    return '' +
      '<div class="insp-step-err" role="alert" tabindex="-1" data-testid="fte-inspector-step-error">' +
        '<div style="min-width:0;flex:1">' +
          '<strong>' + esc(tr.t('insp.stepErrTitle', { row: se.rowNumber, launchId: se.launchId, itemId: se.itemId })) + '</strong>' +
          '<div style="font-size:11.5px;margin-top:2px">' + esc(tr.t('row.err.' + se.code, { itemId: se.itemId })) + '</div>' +
        '</div>' +
        '<div style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0;flex-wrap:wrap">' +
          (se.code === 'evidence_unavailable' ? '<a class="btn btn--xs" href="' + esc(se.rpItemUrl) + '" onclick="return false">' + esc(tr.t('row.openRp')) + '</a>' : '') +
          (se.direction >= 0 && canSkipNext
            ? '<button type="button" class="btn btn--xs btn--primary" data-testid="fte-inspector-skip-btn" data-action="step-skip" data-delta="1">' + esc(tr.t('insp.stepSkipNext')) + '</button>'
            : (se.direction < 0 && canSkipPrev
                ? '<button type="button" class="btn btn--xs btn--primary" data-testid="fte-inspector-skip-btn" data-action="step-skip" data-delta="-1">' + esc(tr.t('insp.stepSkipPrev')) + '</button>'
                : '')) +
          '<button type="button" class="btn btn--xs" data-action="dismiss-step-err">' + esc(tr.t('row.dismiss')) + '</button>' +
        '</div>' +
      '</div>';
  }

  // Render pagination footer (reused by all 3 options; compact=true used in Option B narrow split view)
  function renderPaginationFooter(state, tr, compact) {
    var res = state.result;
    var hideExact = res && res.total === null;
    var leftText = '';
    if (res && res.rows.length > 0) {
      if (compact) {
        if (hideExact && res.upperBoundTotalElements !== null) {
          leftText = tr.t('pg.compactUpper', { from: res.fromIndex, to: res.toIndex, upper: res.upperBoundTotalElements });
        } else if (hideExact) {
          leftText = tr.t('pg.compactUnknown', { from: res.fromIndex, to: res.toIndex });
        } else {
          leftText = tr.t('pg.compactTotal', { from: res.fromIndex, to: res.toIndex, total: res.total });
        }
      } else {
        leftText = tr.t('pg.showing', { from: res.fromIndex, to: res.toIndex }) + ' ';
        if (hideExact && res.upperBoundTotalElements !== null) {
          leftText += tr.t('pg.ofUpperBound', { upper: res.upperBoundTotalElements });
        } else if (hideExact) {
          leftText += tr.t('pg.ofUnknown');
        } else {
          leftText += tr.t('pg.ofTotal', { total: res.total });
        }
      }
    } else if (res) {
      leftText = tr.t('pg.showing', { from: 0, to: 0 });
    } else {
      leftText = tr.t('sum.mockNote', { rows: DATA.projects[state.project].simulatedServerMeta.simulatedRowCount });
    }

    var pageBtns = '';
    if (res && res.rows.length > 0) {
      var cur = res.page;
      var maxKnown = res.knownPages || (res.hasNext ? cur + 1 : cur);
      var startP = Math.max(1, cur - 2);
      var endP = Math.min(maxKnown, Math.max(startP + 3, cur + 1));
      if (hideExact) {
        endP = cur;
      }
      var prevLbl = compact ? '←' : ('← ' + esc(tr.t('pg.prev')));
      var nextLbl = compact ? '→' : (esc(tr.t('pg.next')) + ' →');
      pageBtns += '<button type="button" class="fte-page-btn" data-testid="fte-page-prev" data-page="' + (cur - 1) + '" aria-label="' + esc(tr.t('pg.prev')) + '"' + (!res.hasPrev ? ' disabled' : '') + '>' + prevLbl + '</button>';
      for (var p = startP; p <= endP; p++) {
        pageBtns += '<button type="button" class="fte-page-btn num" data-testid="fte-page-' + p + '" data-page="' + p + '"' + (p === cur ? ' aria-current="page"' : '') + '>' + p + '</button>';
      }
      if (hideExact && res.hasNext) {
        pageBtns += '<span style="padding:0 2px;color:var(--ink-3)">…</span>';
      }
      pageBtns += '<button type="button" class="fte-page-btn" data-testid="fte-page-next" data-page="' + (cur + 1) + '" aria-label="' + esc(tr.t('pg.next')) + '"' + (!res.hasNext ? ' disabled' : '') + '>' + nextLbl + '</button>';
    }

    return '' +
      '<footer class="fte-footer' + (compact ? ' is-compact' : '') + '">' +
        '<div style="display:flex;align-items:center;gap:8px;min-width:0;overflow:hidden">' +
          '<span class="num" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" data-testid="fte-page-info">' + esc(leftText) + '</span>' +
          (!compact ? '<span style="color:var(--ink-4);font-size:11px;white-space:nowrap" class="fte-hide-narrow">' + esc(tr.t('sum.mockNote', { rows: DATA.projects[state.project].simulatedServerMeta.simulatedRowCount })) + '</span>' : '') +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:' + (compact ? '6px' : '10px') + ';flex-shrink:0">' +
          '<label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--ink-3)">' +
            (!compact ? '<span>' + esc(tr.t('pg.rowsPerPage')) + '</span>' : '') +
            '<select class="pj-select" style="height:24px;font-size:11.5px" data-testid="fte-page-size-select" aria-label="' + esc(tr.t('pg.rowsPerPage')) + '">' +
              [25, 50, 100].map(function (sz) {
                return '<option value="' + sz + '"' + (state.pageSize === sz ? ' selected' : '') + '>' + sz + '</option>';
              }).join('') +
            '</select>' +
          '</label>' +
          '<div class="fte-pager" role="navigation" aria-label="Pagination">' + pageBtns + '</div>' +
        '</div>' +
      '</footer>';
  }

  // Reusable initial URL param reader for deterministic deep-links
  function parseInitParams() {
    var out = {};
    try {
      var sp = new URLSearchParams(global.location.search);
      ['view', 'project', 'theme', 'locale', 'density', 'filters', 'page', 'preset', 'harness', 'state', 'popover', 'detail'].forEach(function (k) {
        if (sp.has(k)) out[k] = sp.get(k);
      });
    } catch (e) {}
    return out;
  }

  // Apply scenario preset to state query
  function buildPresetQuery(projectKey, preset) {
    var proj = DATA.projects[projectKey];
    var q = emptyQuery();
    if (preset === 'flagship' || preset === 'page3' || preset === 'longLog') {
      return cloneQuery(proj.flagshipQuery);
    }
    if (preset === 'heavy') {
      q.window = '14d';
      q.statuses = ['FAILED'];
      q.defects = ['TO_INVESTIGATE'];
      if (projectKey === 'clearing') {
        q.lattr = [
          'cycle_id:20261205-001',
          'env:sit',
          'env:uat',
          'region:hk',
          'build:rel:2026.12.05-rc1',
          'eod-critical'
        ];
        q.iattr = [
          'component:Margin Calculation',
          'layer:api',
          'priority:p0',
          'spec:iso20022:pacs008'
        ];
      } else {
        q.lattr = [
          'branch:main',
          'branch:release/4.8',
          'service:checkout',
          'region:eu-west',
          'image:sha256:9f86d0',
          'nightly'
        ];
        q.iattr = [
          'endpoint:v2/charges',
          'protocol:grpc',
          'severity:high',
          'webhook'
        ];
      }
      return q;
    }
    if (preset === 'tcid') {
      q.mode = 'testCaseId';
      q.text = proj.sampleTcid;
      q.window = '14d';
      return q;
    }
    if (preset === 'empty') {
      q.mode = 'scenarioName';
      q.text = 'nonexistent-scenario-xyz-999';
      q.window = '14d';
      return q;
    }
    if (preset === 'historical') {
      q.window = '90d';
      q.statuses = ['FAILED'];
      q.launchName = projectKey === 'clearing' ? 'legacy-october' : 'legacy-v4-4';
      return q;
    }
    if (preset === 'long') {
      q.mode = 'scenarioName';
      q.text = projectKey === 'clearing' ? 'WithoutTruncationOverflow' : 'VerifyWebhookDelivery';
      q.window = '14d';
      return q;
    }
    if (preset === 'interrupted') {
      q = cloneQuery(proj.flagshipQuery);
      q.includeInterrupted = true;
      return q;
    }
    return emptyQuery();
  }

  // DIV-01: Per BACKEND_CONTRACT_V3 §3.5, ONLY startTime_desc is enabled at MVP.
  // Gated sorts remain visible as disabled options labelled "(pending verification)".
  function renderSortOptions(activeSort, tr) {
    var keys = ['startTime_desc', 'startTime_asc', 'name_asc', 'name_desc', 'status_asc'];
    var pend = tr.t('sort.pending');
    return keys.map(function (k) {
      var enabled = ENABLED_SORTS.indexOf(k) !== -1;
      var label = enabled ? tr.t('sort.' + k) : (tr.t('sort.' + k) + ' (' + pend + ')');
      return '<option value="' + k + '"' + (activeSort === k && enabled ? ' selected' : '') + (enabled ? '' : ' disabled') + '>' + esc(label) + '</option>';
    }).join('');
  }

  // Render tag suggestions HTML
  function renderSuggestionsHtml(projectKey, scope, text, existingList, noSuggestions, tr) {
    if (noSuggestions) return '';
    var list = getTagSuggestions(projectKey, scope, text, existingList);
    if (list.length === 0) return '';
    var head = tr.t(scope === 'launch' ? 'flt.launchSuggestHead' : 'flt.caseSuggestHead');
    return '<div class="tag-suggest-head">' + esc(head) + '</div>' +
      list.map(function (tag) {
        var p = parseTag(tag);
        return '<button type="button" class="tag-suggest-item" data-suggest-scope="' + scope + '" data-suggest-val="' + esc(tag) + '">' +
          '<span class="wrap-token">' + formatTagHtml(tag) + '</span>' +
          (p.isBare ? '<span class="tag-suggest-bare">' + esc(tr.t('flt.bare')) + '</span>' : '') +
        '</button>';
      }).join('');
  }

  // Create reusable base controller powering Options A, B, and C with identical rock-solid state invariants!
  function createController(config) {
    var params = parseInitParams();
    var initProj = (params.project && DATA.projects[params.project]) ? params.project : 'clearing';
    var proj = DATA.projects[initProj];

    var state = {
      option: config.option,
      project: initProj,
      locale: (params.locale && I18N.LOCALES[params.locale]) ? params.locale : 'en',
      theme: params.theme === 'dark' ? 'dark' : 'light',
      density: params.density === 'comfortable' ? 'comfortable' : 'compact',
      harnessCollapsed: params.harness === 'collapsed',
      // Underlying Dashboard context — MUST stay intact while searching & inspecting details!
      dashCtx: Object.assign({}, proj.defaultDashboardContext),
      localQ: '',
      dashPopOpen: false,

      // Cross-launch search overlay state (strictly independent lifecycle!)
      searchOpen: params.view === 'dashboard' ? false : true,
      filtersOpen: params.filters ? (params.filters === 'open') : Boolean(config.defaultFiltersOpen),
      activePopover: params.popover || null, // used by Option C
      detailMode: 'split', // used by Option B on wide viewports ('split' | 'overlay')

      draft: cloneQuery(proj.flagshipQuery),
      applied: null,
      sort: 'startTime_desc',
      pageSize: 50,
      page: 1,
      result: null,
      loading: false,
      epoch: 0,
      pendingTimer: null,
      validationError: null,
      tagError: { launch: null, case: null },
      bannerError: null,
      retryCountdown: 0,
      retryTimer: null,
      optInBounded18: false,
      rowErrors: {}, // keyed by "launchId:itemId" -> error code
      simState: params.state || 'normal',
      noSuggestions: false,
      accessRevoked: params.state === 'err_403_revoked',

      // Detail inspection & exact return restoration snapshot
      activeDetail: null, // { ok, item, ambiguousSiblings, rpItemUrl, rpLaunchUrl, rowNumber, idxOnPage }
      activeRowKey: null, // "launchId:itemId"
      inspectorStepError: null, // DEF-UX-007 inline unavailable stepper notice
      savedScrollTop: 0,
      lastReturnedRowKey: null,
      returnFocusSelector: null,
      lattrDraftInput: '',
      iattrDraftInput: '',
      openSuggestScope: null,

      // One-shot entrance animation flags (DEF-UX-006: never replay on typing/click re-renders!)
      animateSheet: false,
      animateInspector: false,
      animateDrawer: false,
      animatePopover: false,

      // V3.2 presentation-agnostic optional UI state (unused by A/B/C)
      initParams: params,
      logWrap: true
    };

    var autoCloseFilters = config.autoCloseFiltersOnSearch !== undefined
      ? Boolean(config.autoCloseFiltersOnSearch)
      : (state.option === 'B');

    var isSplitActive = typeof config.isSplitActive === 'function'
      ? function () { return Boolean(config.isSplitActive(state)); }
      : function () { return state.option === 'B' && state.detailMode === 'split' && window.innerWidth >= 1380; };

    // Guard against focusin synchronously reopening tag suggestions after addTag() refocuses input (DEF-UX-002)
    var suppressSuggestFocusOnce = false;

    function tr() {
      return I18N.createTranslator(state.locale);
    }

    function applyDocAttrs() {
      var info = tr().info;
      document.documentElement.lang = info.htmlLang;
      document.documentElement.setAttribute('data-theme', state.theme);
      document.documentElement.setAttribute('data-density', state.density);
      document.documentElement.setAttribute('data-harness', state.harnessCollapsed ? 'collapsed' : 'open');
    }

    function isDirty() {
      if (!state.applied) {
        return !queriesEqual(state.draft, emptyQuery());
      }
      return !queriesEqual(state.draft, state.applied);
    }

    function cancelInFlight(showNotice) {
      if (state.pendingTimer) {
        clearTimeout(state.pendingTimer);
        state.pendingTimer = null;
      }
      state.epoch += 1;
      if (state.loading) {
        state.loading = false;
        if (showNotice) {
          state.bannerError = { kind: 'cancelled' };
        }
      }
    }

    function clearRetryTimer() {
      if (state.retryTimer) {
        clearInterval(state.retryTimer);
        state.retryTimer = null;
      }
      state.retryCountdown = 0;
    }

    function startRetryCountdown(sec) {
      clearRetryTimer();
      state.retryCountdown = sec;
      state.retryTimer = setInterval(function () {
        state.retryCountdown = Math.max(0, state.retryCountdown - 1);
        if (state.retryCountdown === 0) {
          clearRetryTimer();
        }
        render({ preserveScroll: true });
      }, 1000);
    }

    function switchProject(nextProject) {
      if (!DATA.projects[nextProject]) return;
      // CRITICAL V3 invariant: immediately cancel in-flight, wipe stale results, draft/applied, session & open detail!
      cancelInFlight(false);
      clearRetryTimer();
      state.project = nextProject;
      var p = DATA.projects[nextProject];
      state.dashCtx = Object.assign({}, p.defaultDashboardContext);
      state.localQ = '';
      state.dashPopOpen = false;
      state.draft = emptyQuery();
      state.applied = null;
      state.result = null;
      state.activeDetail = null;
      state.activeRowKey = null;
      state.inspectorStepError = null;
      state.savedScrollTop = 0;
      state.rowErrors = {};
      state.validationError = null;
      state.tagError = { launch: null, case: null };
      state.bannerError = null;
      state.optInBounded18 = false;
      state.activePopover = null;
      state.lattrDraftInput = '';
      state.iattrDraftInput = '';
      state.openSuggestScope = null;
      state.page = 1;
      state.pageSize = 50;
      state.sort = 'startTime_desc';
      if (state.simState === 'err_403_revoked') {
        state.accessRevoked = true;
      } else {
        state.accessRevoked = false;
      }
      render();
    }

    function revokeAccessNow() {
      cancelInFlight(false);
      clearRetryTimer();
      state.accessRevoked = true;
      state.result = null;
      state.applied = null;
      state.activeDetail = null;
      state.activeRowKey = null;
      state.inspectorStepError = null;
      state.rowErrors = {};
      state.bannerError = null;
      state.activePopover = null;
      state.openSuggestScope = null;
      render();
    }

    function runSearch(opts) {
      opts = opts || {};
      if (state.accessRevoked || state.simState === 'err_403_revoked') {
        revokeAccessNow();
        return;
      }
      var queryToUse = opts.useApplied && state.applied ? cloneQuery(state.applied) : cloneQuery(state.draft);
      var v = validateQuery(queryToUse);
      if (!v.ok) {
        state.validationError = tr().t(v.code, v.params);
        render({ preserveScroll: true });
        return;
      }
      state.validationError = null;
      state.tagError = { launch: null, case: null };
      state.bannerError = null;
      state.openSuggestScope = null; // DEF-UX-002
      clearRetryTimer();

      var nextPage = opts.page || 1;
      var nextSort = ENABLED_SORTS.indexOf(opts.sort || state.sort) !== -1 ? (opts.sort || state.sort) : 'startTime_desc';
      var nextSize = opts.pageSize || state.pageSize;
      var isPaging = Boolean(opts.isPaging);
      var optIn = opts.optInBounded18 !== undefined ? opts.optInBounded18 : state.optInBounded18;

      // Cancel any prior in-flight request (AbortSignal + epoch semantics)
      cancelInFlight(false);
      var myEpoch = state.epoch;
      var myProject = state.project;

      // DEF-UX-004: Auto-close floating filter drawer on explicit search submission
      if (autoCloseFilters && !opts.keepDrawer) {
        state.filtersOpen = false;
      }

      var finalize = function () {
        // Stale response guard!
        if (myEpoch !== state.epoch || myProject !== state.project) return;
        state.pendingTimer = null;
        state.loading = false;

        var res = executeSearch(myProject, queryToUse, {
          simState: state.simState,
          page: nextPage,
          pageSize: nextSize,
          sort: nextSort,
          isPaging: isPaging,
          optInBounded18: optIn,
          epoch: myEpoch
        });

        if (!res.ok) {
          if (res.error === 'err_403_revoked') {
            revokeAccessNow();
            return;
          }
          state.bannerError = { kind: res.error };
          if (res.error === 'err_429') {
            startRetryCountdown(res.retryAfterSec || 2);
          }
          // Preserve previous results table intact!
          render({ preserveScroll: true });
          return;
        }

        if (!opts.useApplied) {
          state.applied = cloneQuery(queryToUse);
        }
        state.page = res.page;
        state.sort = res.sort;
        state.pageSize = res.pageSize;
        state.result = res;
        state.rowErrors = {};
        state.activeDetail = null;
        state.activeRowKey = null;
        state.inspectorStepError = null;
        state.savedScrollTop = 0;
        if (!opts.keepPopover) state.activePopover = null;
        render({ scrollTop: 0 });
      };

      if (state.simState === 'slow' && !opts.immediate) {
        state.loading = true;
        render({ preserveScroll: true });
        state.pendingTimer = setTimeout(finalize, 3200);
      } else {
        finalize();
      }
    }

    function openDetail(launchId, itemId, detailOpts) {
      detailOpts = detailOpts || {};
      var wasOpen = Boolean(state.activeDetail);
      // Save exact full-table scroll position BEFORE opening detail (only when entering from table, or non-split switch)
      var scroller = document.querySelector('[data-testid="fte-table-scroll"]');
      var inSplitAlready = wasOpen && isSplitActive();
      if (scroller && !inSplitAlready) {
        state.savedScrollTop = scroller.scrollTop;
      }
      state.openSuggestScope = null; // DEF-UX-002
      var key = launchId + ':' + itemId;
      var resp = fetchExecutionDetail(state.project, launchId, itemId, state.accessRevoked || state.simState === 'err_403_revoked');
      if (!resp.ok) {
        if (resp.error === 'err_403_revoked') {
          revokeAccessNow();
          return;
        }
        // Non-destructive row-level inline feedback — NEVER substitute another execution!
        state.rowErrors[key] = resp.error;
        // DEF-UX-007: If stepping via ↑ Prev / ↓ Next inside Evidence Inspector, also show inline notice inside Inspector!
        if (detailOpts.fromStepper && state.activeDetail) {
          var errIdx = typeof detailOpts.targetIdx === 'number' ? detailOpts.targetIdx : state.activeDetail.idxOnPage;
          var errRowNum = state.result && errIdx >= 0 ? (state.result.fromIndex + errIdx) : 1;
          state.inspectorStepError = {
            launchId: launchId,
            itemId: itemId,
            idxOnPage: errIdx,
            rowNumber: errRowNum,
            code: resp.error,
            direction: detailOpts.delta || 1,
            rpItemUrl: '#rp-mock/' + encodeURIComponent(state.project) + '/launches/all/' + launchId + '/' + itemId
          };
          render({ preserveScroll: true, focusSelector: '[data-testid="fte-inspector-step-error"]' });
          return;
        }
        render({ preserveScroll: true, focusSelector: '[data-testid="fte-row-link-' + launchId + '-' + itemId + '"]' });
        return;
      }
      delete state.rowErrors[key];
      state.inspectorStepError = null;
      // Find row number inside current page
      var idxOnPage = -1;
      if (state.result) {
        for (var i = 0; i < state.result.rows.length; i++) {
          if (state.result.rows[i].launchId === launchId && state.result.rows[i].itemId === itemId) {
            idxOnPage = i;
            break;
          }
        }
      }
      resp.idxOnPage = idxOnPage;
      resp.rowNumber = state.result && idxOnPage >= 0 ? (state.result.fromIndex + idxOnPage) : 1;
      state.activeDetail = resp;
      state.activeRowKey = key;
      state.lastReturnedRowKey = null;
      state.activePopover = null;
      if (!wasOpen) state.animateInspector = true;
      var willSplit = isSplitActive();
      render({
        preserveScroll: true,
        scrollActiveIntoView: willSplit,
        focusSelector: config.focusInspectorOnOpen ? '[data-testid="fte-back-to-results"]' : '[data-testid="fte-inspector-title"]'
      });
    }

    function closeDetailAndRestore() {
      if (!state.activeDetail) return;
      var item = state.activeDetail.item;
      var targetKey = item.launchId + ':' + item.itemId;
      var targetSel = '[data-testid="fte-row-link-' + item.launchId + '-' + item.itemId + '"]';
      var restoreScroll = state.savedScrollTop;
      // Reuse already-fetched page results (zero re-search!) and preserve applied + uncommitted draft!
      state.activeDetail = null;
      state.activeRowKey = null;
      state.inspectorStepError = null;
      state.openSuggestScope = null;
      state.lastReturnedRowKey = targetKey;
      render({ scrollTop: restoreScroll, focusSelector: targetSel, preventFocusScroll: true });
      setTimeout(function () {
        var el = document.querySelector('[data-testid="fte-row-' + item.launchId + '-' + item.itemId + '"]');
        if (el) el.classList.remove('is-returning');
      }, 950);
    }

    function stepDetail(delta, fromErrorCursor) {
      if (!state.activeDetail || !state.result) return;
      var baseIdx = (fromErrorCursor && state.inspectorStepError)
        ? state.inspectorStepError.idxOnPage
        : (state.inspectorStepError && ((delta > 0 && state.inspectorStepError.direction > 0) || (delta < 0 && state.inspectorStepError.direction < 0))
            ? state.inspectorStepError.idxOnPage
            : state.activeDetail.idxOnPage);
      var nextIdx = baseIdx + delta;
      if (nextIdx < 0 || nextIdx >= state.result.rows.length) return;
      var r = state.result.rows[nextIdx];
      openDetail(r.launchId, r.itemId, { fromStepper: true, targetIdx: nextIdx, delta: delta });
    }

    function openSearch(seedText, triggerSelector) {
      if (!state.searchOpen) {
        var activeEl = document.activeElement;
        var activeTid = activeEl && activeEl.getAttribute ? activeEl.getAttribute('data-testid') : null;
        state.returnFocusSelector = triggerSelector || (activeTid ? '[data-testid="' + activeTid + '"]' : '#pj-global-search');
        state.animateSheet = true;
      }
      state.dashPopOpen = false;
      state.openSuggestScope = null;
      state.searchOpen = true;
      if (typeof seedText === 'string' && seedText.trim().length > 0) {
        // DIV-14: Start a clean seeded query so hidden flagship tags don't silently filter out user's local search text
        var clean = emptyQuery();
        clean.mode = 'scenarioName';
        clean.text = seedText.trim();
        clean.window = '14d';
        state.draft = clean;
        state.validationError = null;
        if (clean.text.length >= 2) {
          runSearch({ page: 1 });
          return;
        }
      }
      render({ focusSelector: '[data-testid="fte-query-input"]' });
    }

    function closeSearch() {
      cancelInFlight(false);
      state.searchOpen = false;
      state.activeDetail = null;
      state.activeRowKey = null;
      state.inspectorStepError = null;
      state.activePopover = null;
      state.openSuggestScope = null;
      var restoreSel = state.returnFocusSelector || '#pj-global-search';
      state.returnFocusSelector = null;
      render({ focusSelector: restoreSel, preventFocusScroll: true });
      // Fallback if saved trigger was transient (e.g. zero-match CTA no longer in DOM)
      if (!document.activeElement || document.activeElement === document.body) {
        var gs = document.getElementById('pj-global-search');
        if (gs) gs.focus({ preventScroll: true });
      }
    }

    function addTag(scope, raw) {
      var list = scope === 'launch' ? state.draft.lattr : state.draft.iattr;
      var check = canAddTag(list, scope, raw);
      if (!check.ok) {
        state.tagError[scope] = tr().t(check.code, check.params);
        suppressSuggestFocusOnce = true;
        state.openSuggestScope = null;
        render({ preserveScroll: true, focusSelector: '[data-testid="fte-' + (scope === 'launch' ? 'lattr' : 'iattr') + '-input"]' });
        return false;
      }
      state.tagError[scope] = null;
      state.validationError = null;
      list.push(check.tag);
      if (scope === 'launch') state.lattrDraftInput = '';
      else state.iattrDraftInput = '';
      state.openSuggestScope = null;
      suppressSuggestFocusOnce = true; // DEF-UX-002: do not synchronously reopen dropdown on refocus
      render({ preserveScroll: true, focusSelector: '[data-testid="fte-' + (scope === 'launch' ? 'lattr' : 'iattr') + '-input"]' });
      return true;
    }

    function removeChip(type, val) {
      if (type === 'status') state.draft.statuses = state.draft.statuses.filter(function (s) { return s !== val; });
      else if (type === 'defect') state.draft.defects = state.draft.defects.filter(function (d) { return d !== val; });
      else if (type === 'window') { state.draft.window = '14d_auto'; state.draft.dateFrom = ''; state.draft.dateTo = ''; }
      else if (type === 'launchName') state.draft.launchName = '';
      else if (type === 'includeInterrupted') state.draft.includeInterrupted = false;
      else if (type === 'hasRetries') state.draft.hasRetries = false;
      else if (type === 'lattr') state.draft.lattr = state.draft.lattr.filter(function (t) { return t !== val; });
      else if (type === 'iattr') state.draft.iattr = state.draft.iattr.filter(function (t) { return t !== val; });
      state.validationError = null;
      render({ preserveScroll: true });
    }

    function restoreChip(type, val) {
      if (!state.applied) return;
      if (type === 'status' && state.draft.statuses.indexOf(val) === -1) state.draft.statuses.push(val);
      else if (type === 'defect' && state.draft.defects.indexOf(val) === -1) state.draft.defects.push(val);
      else if (type === 'window') { state.draft.window = state.applied.window; state.draft.dateFrom = state.applied.dateFrom; state.draft.dateTo = state.applied.dateTo; }
      else if (type === 'launchName') state.draft.launchName = state.applied.launchName;
      else if (type === 'includeInterrupted') state.draft.includeInterrupted = true;
      else if (type === 'hasRetries') state.draft.hasRetries = true;
      else if (type === 'lattr' && state.draft.lattr.indexOf(val) === -1) state.draft.lattr.push(val);
      else if (type === 'iattr' && state.draft.iattr.indexOf(val) === -1) state.draft.iattr.push(val);
      render({ preserveScroll: true });
    }

    function discardDraft() {
      if (state.applied) {
        state.draft = cloneQuery(state.applied);
      } else {
        state.draft = emptyQuery();
      }
      state.lattrDraftInput = '';
      state.iattrDraftInput = '';
      state.openSuggestScope = null; // DEF-UX-002
      state.validationError = null;
      state.tagError = { launch: null, case: null };
      render({ preserveScroll: true });
    }

    function resetAll() {
      cancelInFlight(false);
      clearRetryTimer();
      state.draft = emptyQuery();
      state.applied = null;
      state.result = null;
      state.activeDetail = null;
      state.activeRowKey = null;
      state.inspectorStepError = null;
      state.rowErrors = {};
      state.validationError = null;
      state.tagError = { launch: null, case: null };
      state.bannerError = null;
      state.optInBounded18 = false;
      state.lattrDraftInput = '';
      state.iattrDraftInput = '';
      state.openSuggestScope = null; // DEF-UX-002
      state.sort = 'startTime_desc';
      state.page = 1;
      render({ focusSelector: '[data-testid="fte-query-input"]' });
    }

    function applyPreset(preset) {
      if (!preset || preset === 'pick') return;
      state.searchOpen = true;
      state.simState = state.simState === 'err_403_revoked' ? 'normal' : state.simState;
      state.accessRevoked = false;
      state.optInBounded18 = false;
      state.bannerError = null;
      state.validationError = null;
      state.tagError = { launch: null, case: null };
      state.draft = buildPresetQuery(state.project, preset);
      if (preset === 'defaultEmpty') {
        state.applied = null;
        state.result = null;
        state.activeDetail = null;
        render({ focusSelector: '[data-testid="fte-query-input"]' });
        return;
      }
      var targetPage = preset === 'page3' ? 3 : 1;
      if (preset === 'page3' && state.project === 'payments-api') {
        state.pageSize = 25;
      }
      runSearch({ page: targetPage, immediate: true });
      if (preset === 'longLog' && state.result && state.result.rows && state.result.rows.length > 0) {
        var firstRow = state.result.rows[0];
        openDetail(firstRow.launchId, firstRow.itemId);
      }
    }

    function render(opts) {
      opts = opts || {};
      applyDocAttrs();

      // Snapshot scrollTop if preserveScroll requested
      var prevScroll = null;
      if (opts.preserveScroll) {
        var curScroller = document.querySelector('[data-testid="fte-table-scroll"]');
        if (curScroller) prevScroll = curScroller.scrollTop;
      }
      var prevRailScroll = null;
      var curRail = document.querySelector('.opta-rail-scroll, .optb-drawer-scroll');
      if (curRail) prevRailScroll = curRail.scrollTop;

      // Remember text input cursor when typing locally
      var activeId = document.activeElement && document.activeElement.getAttribute('data-testid');
      var selStart = null;
      var selEnd = null;
      if (opts.keepTypingFocus && document.activeElement && typeof document.activeElement.selectionStart === 'number') {
        selStart = document.activeElement.selectionStart;
        selEnd = document.activeElement.selectionEnd;
      }

      config.renderRoot(state, tr(), api);

      // Clear one-shot entrance animation flags immediately after DOM commit (DEF-UX-006)
      state.animateSheet = false;
      state.animateInspector = false;
      state.animateDrawer = false;
      state.animatePopover = false;

      // Apply / remove `inert` & `aria-hidden` on underlying Dashboard shell while modal dialog is open (DEF-UX-003 / DEF-V32-004)
      var bgRoot = document.querySelector('.pj-root');
      if (bgRoot) {
        if (state.searchOpen) {
          bgRoot.setAttribute('inert', '');
          bgRoot.setAttribute('aria-hidden', 'true');
        } else {
          bgRoot.removeAttribute('inert');
          bgRoot.removeAttribute('aria-hidden');
        }
      }

      // Restore scroll positions deterministically
      var nextScroller = document.querySelector('[data-testid="fte-table-scroll"]');
      if (nextScroller) {
        if (typeof opts.scrollTop === 'number') {
          nextScroller.scrollTop = opts.scrollTop;
        } else if (prevScroll !== null) {
          nextScroller.scrollTop = prevScroll;
        }
        // DEF-UX-011: Keep active row cleanly inside view when entering Option B split mode
        // (does NOT mutate state.savedScrollTop used when returning to full-width table!)
        if (opts.scrollActiveIntoView && state.activeDetail) {
          var ar = nextScroller.querySelector('[data-testid="fte-row-' + state.activeDetail.item.launchId + '-' + state.activeDetail.item.itemId + '"]');
          if (ar && typeof ar.scrollIntoView === 'function') {
            ar.scrollIntoView({ block: 'nearest' });
          }
        }
      }
      var nextRail = document.querySelector('.opta-rail-scroll, .optb-drawer-scroll');
      if (nextRail && prevRailScroll !== null) {
        nextRail.scrollTop = prevRailScroll;
      }

      // Restore focus
      if (opts.focusSelector) {
        var fel = document.querySelector(opts.focusSelector);
        if (fel) {
          try { fel.focus({ preventScroll: Boolean(opts.preventFocusScroll) }); } catch (e) {}
          // Double check scrollTop wasn't altered by focus in any browser engine
          if (typeof opts.scrollTop === 'number' && nextScroller) {
            nextScroller.scrollTop = opts.scrollTop;
          }
        }
      } else if (opts.keepTypingFocus && activeId) {
        var tel = document.querySelector('[data-testid="' + activeId + '"]');
        if (tel) {
          try {
            tel.focus({ preventScroll: true });
            if (selStart !== null && typeof tel.setSelectionRange === 'function') {
              tel.setSelectionRange(selStart, selEnd);
            }
          } catch (e) {}
        }
      }

      if (typeof config.afterRender === 'function') {
        config.afterRender(state, api, opts);
      }
    }

    // Bind global event delegation once
    function bindEvents() {
      var root = document.getElementById('app-root');

      root.addEventListener('click', function (ev) {
        var target = ev.target.closest('button, a');
        if (!target) {
          // Click outside popovers closes them softly
          if (state.activePopover && !ev.target.closest('.optc-popover, .hyb-popover, [data-toggle-popover]')) {
            state.activePopover = null;
            render({ preserveScroll: true });
          }
          // Click outside tag suggestion menu closes it
          if (state.openSuggestScope && !ev.target.closest('.tag-input-wrap')) {
            state.openSuggestScope = null;
            render({ preserveScroll: true });
          }
          // Click on backdrop scrim for slide-over detail closes detail FIRST (not whole search!)
          if (ev.target.classList.contains('fte-detail-scrim')) {
            closeDetailAndRestore();
          } else if (ev.target.classList.contains('optb-filter-scrim')) {
            state.filtersOpen = false;
            render({ preserveScroll: true });
          }
          return;
        }

        if (typeof config.onClick === 'function' && config.onClick(ev, target, state, api) === true) {
          return;
        }

        var testid = target.getAttribute('data-testid');
        var action = target.getAttribute('data-action');

        if (testid === 'proto-harness-toggle') {
          state.harnessCollapsed = true;
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'proto-harness-restore') {
          state.harnessCollapsed = false;
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'proto-open-search') {
          openSearch();
          return;
        }
        if (testid === 'proto-nosuggest-toggle') {
          state.noSuggestions = !state.noSuggestions;
          state.openSuggestScope = null;
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'pj-theme-toggle' || testid === 'fte-theme-toggle') {
          state.theme = state.theme === 'dark' ? 'light' : 'dark';
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'pj-density-toggle' || testid === 'fte-density-toggle') {
          state.density = state.density === 'compact' ? 'comfortable' : 'compact';
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'pj-open-cross-search-btn' || action === 'open-cross-from-pop' || action === 'open-cross-from-zero') {
          var trigSel = testid === 'pj-open-cross-search-btn'
            ? '[data-testid="pj-open-cross-search-btn"]'
            : (action === 'open-cross-from-zero' ? '[data-testid="pj-zero-match-cta"]' : '#pj-global-search');
          openSearch(state.localQ, trigSel);
          return;
        }
        if (action === 'clear-local-q') {
          state.localQ = '';
          render();
          return;
        }
        if (target.hasAttribute('data-dash-mode')) {
          state.dashCtx.workspace = target.getAttribute('data-dash-mode');
          render();
          return;
        }
        if (testid === 'fte-close-btn') {
          closeSearch();
          return;
        }
        if (testid === 'fte-search-btn' || action === 'apply-and-search') {
          state.optInBounded18 = false;
          runSearch({ page: 1 });
          return;
        }
        if (testid === 'fte-cancel-btn') {
          cancelInFlight(true);
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'fte-reset-btn' || action === 'reset-all') {
          resetAll();
          return;
        }
        if (action === 'clear-query') {
          state.draft.text = '';
          state.validationError = null;
          render({ preserveScroll: true, focusSelector: '[data-testid="fte-query-input"]' });
          return;
        }
        if (testid === 'fte-discard-draft-btn') {
          discardDraft();
          return;
        }
        // DEF-UX-001: Check data-toggle-popover BEFORE fte-filter-toggle so popover pills are never intercepted!
        if (target.hasAttribute('data-toggle-popover')) {
          var pop = target.getAttribute('data-toggle-popover');
          var openingPop = state.activePopover !== pop;
          state.activePopover = openingPop ? pop : null;
          if (openingPop) state.animatePopover = true;
          state.openSuggestScope = null;
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'fte-filter-toggle') {
          var openingFlt = !state.filtersOpen;
          state.filtersOpen = openingFlt;
          if (openingFlt && state.option === 'B') state.animateDrawer = true;
          state.openSuggestScope = null;
          render({ preserveScroll: true });
          return;
        }
        if (action === 'close-filter-drawer') {
          state.filtersOpen = false;
          state.openSuggestScope = null;
          render({ preserveScroll: true, focusSelector: '[data-testid="fte-filter-toggle"]' });
          return;
        }
        if (action === 'close-popover') {
          state.activePopover = null;
          render({ preserveScroll: true });
          return;
        }
        if (target.hasAttribute('data-toggle-status')) {
          var st = target.getAttribute('data-toggle-status');
          var idx = state.draft.statuses.indexOf(st);
          if (idx === -1) state.draft.statuses.push(st);
          else state.draft.statuses.splice(idx, 1);
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (target.hasAttribute('data-toggle-defect')) {
          var df = target.getAttribute('data-toggle-defect');
          var di = state.draft.defects.indexOf(df);
          if (di === -1) {
            state.draft.defects.push(df);
            if (state.draft.statuses.indexOf('FAILED') === -1) state.draft.statuses.push('FAILED');
          } else {
            state.draft.defects.splice(di, 1);
          }
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'fte-lattr-add-btn') {
          addTag('launch', state.lattrDraftInput);
          return;
        }
        if (testid === 'fte-iattr-add-btn') {
          addTag('case', state.iattrDraftInput);
          return;
        }
        if (target.hasAttribute('data-suggest-val')) {
          addTag(target.getAttribute('data-suggest-scope'), target.getAttribute('data-suggest-val'));
          return;
        }
        if (target.hasAttribute('data-chip-remove')) {
          removeChip(target.getAttribute('data-chip-remove'), target.getAttribute('data-chip-val'));
          return;
        }
        if (target.hasAttribute('data-chip-restore')) {
          restoreChip(target.getAttribute('data-chip-restore'), target.getAttribute('data-chip-val'));
          return;
        }
        if (target.hasAttribute('data-open-launch') && target.hasAttribute('data-open-item')) {
          openDetail(Number(target.getAttribute('data-open-launch')), Number(target.getAttribute('data-open-item')));
          return;
        }
        if (target.hasAttribute('data-dismiss-row-err')) {
          delete state.rowErrors[target.getAttribute('data-dismiss-row-err')];
          render({ preserveScroll: true });
          return;
        }
        if (testid === 'fte-back-to-results') {
          closeDetailAndRestore();
          return;
        }
        if (testid === 'fte-inspector-prev') {
          stepDetail(-1);
          return;
        }
        if (testid === 'fte-inspector-next') {
          stepDetail(1);
          return;
        }
        if (action === 'step-skip') {
          stepDetail(Number(target.getAttribute('data-delta')) || 1, true);
          return;
        }
        if (action === 'dismiss-step-err') {
          state.inspectorStepError = null;
          render({ preserveScroll: true, focusSelector: '[data-testid="fte-back-to-results"]' });
          return;
        }
        if (action === 'toggle-detail-mode') {
          state.detailMode = state.detailMode === 'split' ? 'overlay' : 'split';
          render({ preserveScroll: true });
          return;
        }
        if (target.hasAttribute('data-page')) {
          var nextP = Number(target.getAttribute('data-page'));
          if (!isNaN(nextP) && nextP >= 1) {
            runSearch({ useApplied: true, page: nextP, isPaging: true });
          }
          return;
        }
        if (action === 'optin-bounded-18') {
          state.optInBounded18 = true;
          runSearch({ page: 1, optInBounded18: true });
          return;
        }
        if (action === 'retry-search') {
          if (state.simState === 'err_429' || state.simState === 'err_504' || state.simState === 'err_502') {
            state.simState = 'normal';
          }
          runSearch({ page: state.result ? state.page : 1, useApplied: Boolean(state.applied && !isDirty()) });
          return;
        }
        if (action === 'refresh-session') {
          if (state.simState === 'err_410') state.simState = 'normal';
          runSearch({ page: 1, useApplied: true });
          return;
        }
        if (action === 'dismiss-banner') {
          state.bannerError = null;
          render({ preserveScroll: true });
          return;
        }
        if (action === 'restore-access') {
          state.simState = 'normal';
          state.accessRevoked = false;
          render();
          return;
        }
        if (action === 'load-flagship') {
          applyPreset('flagship');
          return;
        }
        if (action === 'copy-logs' && state.activeDetail) {
          var txt = (state.activeDetail.item.logs || []).map(function (l) {
            return '[' + l.level + '] ' + l.offset + ' ' + l.msg;
          }).join('\n');
          try { if (navigator.clipboard) navigator.clipboard.writeText(txt); } catch (e) {}
          target.textContent = tr().t('insp.copied');
          setTimeout(function () { target.textContent = tr().t('insp.copyLogs'); }, 1500);
          return;
        }
      });

      root.addEventListener('change', function (ev) {
        var el = ev.target;
        var tid = el.getAttribute('data-testid');
        if (tid === 'pj-project-select' || tid === 'fte-project-select') {
          switchProject(el.value);
          return;
        }
        if (tid === 'pj-locale-select' || tid === 'fte-locale-select') {
          state.locale = el.value;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'pj-scope-select') {
          state.dashCtx.scope = el.value;
          render();
          return;
        }
        if (tid === 'pj-window-select') {
          state.dashCtx.window = el.value;
          render();
          return;
        }
        if (tid === 'proto-state-select') {
          state.simState = el.value;
          state.optInBounded18 = false;
          if (state.simState === 'err_403_revoked') {
            revokeAccessNow();
            return;
          }
          state.accessRevoked = false;
          state.bannerError = null;
          clearRetryTimer();
          if (state.simState === 'err_410') {
            state.bannerError = { kind: 'err_410' };
            render({ preserveScroll: true });
            return;
          }
          if (state.simState === 'slow' && state.searchOpen && state.applied) {
            runSearch({ useApplied: true, page: state.page });
            return;
          }
          if (state.searchOpen && state.applied) {
            runSearch({ useApplied: true, page: 1 });
          } else {
            render({ preserveScroll: true });
          }
          return;
        }
        if (tid === 'proto-scenario-select') {
          var val = el.value;
          el.value = 'pick';
          applyPreset(val);
          return;
        }
        if (tid === 'fte-mode-select') {
          state.draft.mode = el.value;
          state.validationError = null;
          render({ preserveScroll: true, focusSelector: '[data-testid="fte-query-input"]' });
          return;
        }
        if (tid === 'fte-window-select') {
          state.draft.window = el.value;
          if (el.value === 'custom' && !state.draft.dateFrom) {
            state.draft.dateFrom = '2026-11-21';
            state.draft.dateTo = '2026-12-05';
          }
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'fte-date-from') {
          state.draft.dateFrom = el.value;
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'fte-date-to') {
          state.draft.dateTo = el.value;
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'fte-include-interrupted') {
          state.draft.includeInterrupted = el.checked;
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'fte-has-retries') {
          state.draft.hasRetries = el.checked;
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'fte-status-select') {
          state.draft.statuses = el.value ? [el.value] : [];
          state.validationError = null;
          render({ preserveScroll: true });
          return;
        }
        if (tid === 'fte-sort-select') {
          if (ENABLED_SORTS.indexOf(el.value) === -1) {
            el.value = state.sort;
            return;
          }
          if (state.applied) {
            // DIV-13: Changing sort/pageSize starts a fresh Page 1 search (not cursor continuation)
            runSearch({ useApplied: true, page: 1, sort: el.value, isPaging: false });
          } else {
            state.sort = el.value;
            render({ preserveScroll: true });
          }
          return;
        }
        if (tid === 'fte-page-size-select') {
          var nextSz = Number(el.value) || 50;
          if (state.applied) {
            runSearch({ useApplied: true, page: 1, pageSize: nextSz, isPaging: false });
          } else {
            state.pageSize = nextSz;
            render({ preserveScroll: true });
          }
          return;
        }
      });

      root.addEventListener('input', function (ev) {
        var el = ev.target;
        var tid = el.getAttribute('data-testid');
        if (tid === 'pj-global-search') {
          state.localQ = el.value;
          state.dashPopOpen = true;
          render({ keepTypingFocus: true });
          return;
        }
        if (tid === 'fte-query-input') {
          state.draft.text = el.value;
          state.validationError = null;
          // ZERO queries while typing — explicit submit only!
          render({ preserveScroll: true, keepTypingFocus: true });
          return;
        }
        if (tid === 'fte-launch-name-input') {
          state.draft.launchName = el.value;
          state.validationError = null;
          render({ preserveScroll: true, keepTypingFocus: true });
          return;
        }
        if (tid === 'fte-lattr-input') {
          state.lattrDraftInput = el.value;
          state.tagError.launch = null;
          state.openSuggestScope = state.noSuggestions ? null : 'launch';
          render({ preserveScroll: true, keepTypingFocus: true });
          return;
        }
        if (tid === 'fte-iattr-input') {
          state.iattrDraftInput = el.value;
          state.tagError.case = null;
          state.openSuggestScope = state.noSuggestions ? null : 'case';
          render({ preserveScroll: true, keepTypingFocus: true });
          return;
        }
      });

      root.addEventListener('focusin', function (ev) {
        var tid = ev.target.getAttribute && ev.target.getAttribute('data-testid');
        if (tid === 'pj-global-search' && !state.dashPopOpen) {
          state.dashPopOpen = true;
          var pop = document.querySelector('[data-testid="pj-search-popover"]');
          if (pop) pop.classList.add('open');
        }
        if ((tid === 'fte-lattr-input' || tid === 'fte-iattr-input') && suppressSuggestFocusOnce) {
          suppressSuggestFocusOnce = false;
          return;
        }
        if (tid === 'fte-lattr-input' && !state.noSuggestions) {
          state.openSuggestScope = 'launch';
          var lm = document.querySelector('[data-testid="fte-lattr-suggestions"]');
          if (lm) {
            lm.innerHTML = renderSuggestionsHtml(state.project, 'launch', state.lattrDraftInput, state.draft.lattr, state.noSuggestions, tr());
            if (lm.innerHTML) lm.classList.add('open');
          }
        }
        if (tid === 'fte-iattr-input' && !state.noSuggestions) {
          state.openSuggestScope = 'case';
          var im = document.querySelector('[data-testid="fte-iattr-suggestions"]');
          if (im) {
            im.innerHTML = renderSuggestionsHtml(state.project, 'case', state.iattrDraftInput, state.draft.iattr, state.noSuggestions, tr());
            if (im.innerHTML) im.classList.add('open');
          }
        }
      });

      document.addEventListener('click', function (ev) {
        if (state.dashPopOpen && !ev.target.closest('.pj-search-wrap')) {
          state.dashPopOpen = false;
          var pop = document.querySelector('[data-testid="pj-search-popover"]');
          if (pop) pop.classList.remove('open');
        }
      });

      // Global keyboard shortcuts & modal focus discipline
      document.addEventListener('keydown', function (ev) {
        var active = document.activeElement;
        var tid = active && active.getAttribute ? active.getAttribute('data-testid') : '';
        var inInput = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');

        // Alt+Shift+F opens cross-launch search anywhere
        if (ev.altKey && ev.shiftKey && (ev.key === 'F' || ev.key === 'f')) {
          ev.preventDefault();
          openSearch(state.searchOpen ? undefined : state.localQ);
          return;
        }

        // `/` focuses underlying local Dashboard search when cross-launch overlay is closed
        if (!state.searchOpen && ev.key === '/' && !inInput && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          ev.preventDefault();
          var gs = document.getElementById('pj-global-search');
          if (gs) { gs.focus(); gs.select(); }
          return;
        }

        // Shift+Enter inside #pj-global-search opens cross-launch search with current text
        if (!state.searchOpen && tid === 'pj-global-search' && ev.key === 'Enter' && ev.shiftKey) {
          ev.preventDefault();
          openSearch(state.localQ);
          return;
        }

        if (!state.searchOpen) {
          if (ev.key === 'Escape' && state.dashPopOpen) {
            state.dashPopOpen = false;
            var pop = document.querySelector('[data-testid="pj-search-popover"]');
            if (pop) pop.classList.remove('open');
          }
          return;
        }

        // Inside search overlay: Enter on tag inputs adds tag (does NOT submit search prematurely!)
        if (ev.key === 'Enter' && tid === 'fte-lattr-input') {
          ev.preventDefault();
          if (state.lattrDraftInput.trim()) addTag('launch', state.lattrDraftInput);
          else runSearch({ page: 1 });
          return;
        }
        if (ev.key === 'Enter' && tid === 'fte-iattr-input') {
          ev.preventDefault();
          if (state.iattrDraftInput.trim()) addTag('case', state.iattrDraftInput);
          else runSearch({ page: 1 });
          return;
        }
        if (ev.key === 'Enter' && (tid === 'fte-query-input' || tid === 'fte-launch-name-input')) {
          ev.preventDefault();
          state.optInBounded18 = false;
          runSearch({ page: 1 });
          return;
        }

        // Alt+ArrowLeft returns from detail
        if (ev.altKey && ev.key === 'ArrowLeft' && state.activeDetail) {
          ev.preventDefault();
          closeDetailAndRestore();
          return;
        }

        // Escape layered dismissal: suggest menu -> popover -> custom hook -> detail inspector -> floating filter drawer -> search dialog
        if (ev.key === 'Escape') {
          ev.preventDefault();
          if (state.openSuggestScope) {
            state.openSuggestScope = null;
            render({ preserveScroll: true });
            return;
          }
          if (state.activePopover) {
            state.activePopover = null;
            render({ preserveScroll: true });
            return;
          }
          if (typeof config.onEscape === 'function' && config.onEscape(state, api) === true) {
            return;
          }
          if (state.activeDetail) {
            closeDetailAndRestore();
            return;
          }
          if (autoCloseFilters && state.filtersOpen) {
            state.filtersOpen = false;
            render({ preserveScroll: true, focusSelector: '[data-testid="fte-filter-toggle"]' });
            return;
          }
          closeSearch();
          return;
        }

        if (typeof config.onKeyDown === 'function' && config.onKeyDown(ev, state, api, { inInput: inInput, tid: tid }) === true) {
          return;
        }

        // Accessible Tab focus trap within active dialog (DEF-UX-003: captures focus from <body>/outside too!)
        if (ev.key === 'Tab') {
          var dlg = document.querySelector('[data-testid="fte-dialog"]');
          if (!dlg) return;
          var focusables = Array.prototype.slice.call(
            dlg.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
          ).filter(function (el) {
            return el.offsetParent !== null;
          });
          if (focusables.length === 0) return;
          var first = focusables[0];
          var last = focusables[focusables.length - 1];
          if (!dlg.contains(document.activeElement)) {
            ev.preventDefault();
            (ev.shiftKey ? last : first).focus();
            return;
          }
          if (ev.shiftKey && document.activeElement === first) {
            ev.preventDefault();
            last.focus();
          } else if (!ev.shiftKey && document.activeElement === last) {
            ev.preventDefault();
            first.focus();
          }
        }
      });
    }

    var api = {
      isDirty: isDirty,
      countActiveFilters: function () { return countActiveFilters(state.draft); },
      getActiveOrKey: function () { return getActiveOrKey(state.draft.lattr); },
      runSearch: runSearch,
      openDetail: openDetail,
      stepDetail: stepDetail,
      closeDetailAndRestore: closeDetailAndRestore,
      render: render
    };

    // Initial boot (DEF-UX-001: preserve ?popover=* & ?filters=open deep links!)
    bindEvents();
    if (params.preset) {
      applyPreset(params.preset);
      if (params.popover) {
        state.activePopover = params.popover;
        render({ preserveScroll: true });
      }
      if (params.filters === 'open' && autoCloseFilters) {
        state.filtersOpen = true;
        render({ preserveScroll: true });
      }
    } else if (state.searchOpen && !state.accessRevoked) {
      var initPage = Number(params.page) || 1;
      runSearch({
        page: initPage,
        immediate: true,
        keepPopover: Boolean(params.popover),
        keepDrawer: params.filters === 'open'
      });
    } else {
      render();
    }
    if (params.detail && (params.detail === 'open' || params.detail === 'expand' || params.detail === 'overlay') && state.result && state.result.rows && state.result.rows.length > 0 && !state.activeDetail) {
      if (params.detail === 'expand' || params.detail === 'overlay') {
        state.detailMode = params.detail;
      }
      var bootRow = state.result.rows[0];
      openDetail(bootRow.launchId, bootRow.itemId);
    } else if (params.detail === 'expand' && state.activeDetail) {
      state.detailMode = 'expand';
      render({ preserveScroll: true });
    }

    // Expose safe debug read-only hook for inspection/QA (no external side effects)
    global.__FTE_V3_STATE__ = state;
    return api;
  }

  global.FTE_V3 = {
    ENABLED_SORTS: ENABLED_SORTS,
    TOTAL_ACCURACY_STATES: TOTAL_ACCURACY_STATES,
    esc: esc,
    ICONS: ICONS,
    emptyQuery: emptyQuery,
    cloneQuery: cloneQuery,
    queriesEqual: queriesEqual,
    parseTag: parseTag,
    getActiveOrKey: getActiveOrKey,
    canAddTag: canAddTag,
    validateQuery: validateQuery,
    countActiveFilters: countActiveFilters,
    buildPresetQuery: buildPresetQuery,
    executeSearch: executeSearch,
    fetchExecutionDetail: fetchExecutionDetail,
    getTagSuggestions: getTagSuggestions,
    formatTagHtml: formatTagHtml,
    rankDifferentiatingTags: rankDifferentiatingTags,
    buildDiffChips: buildDiffChips,
    renderChipsHtml: renderChipsHtml,
    renderHarnessBar: renderHarnessBar,
    renderDashboardShell: renderDashboardShell,
    renderContextStrip: renderContextStrip,
    renderSummaryText: renderSummaryText,
    renderNoticeBanner: renderNoticeBanner,
    renderRowMicroTags: renderRowMicroTags,
    renderExclusionBadge: renderExclusionBadge,
    renderInspectorContent: renderInspectorContent,
    renderInspectorFooter: renderInspectorFooter,
    renderInspectorStepError: renderInspectorStepError,
    renderPaginationFooter: renderPaginationFooter,
    renderSortOptions: renderSortOptions,
    renderSuggestionsHtml: renderSuggestionsHtml,
    createController: createController
  };
})(window);
