/**
 * Shared Project Quality Intelligence V1 domain & DTO contracts.
 * Consumed by both `bff/src/project/*` and `prototype/src/project/*`.
 */
import type { Counts, DefectCounts, HealthState, LaunchStatus, RpAttribute } from './types';
import type {
  EvidenceBaselineStatus,
  ItemEvidenceLaunchContextDto,
  ProjectSearchCapabilitiesDto,
} from './searchTypes';

export type DefectCategory =
  | 'TO_INVESTIGATE'
  | 'PRODUCT_BUG'
  | 'AUTOMATION_BUG'
  | 'SYSTEM_ISSUE'
  | 'NO_DEFECT';

export interface DefectSubtypeInfo {
  locator: string;
  typeRef: DefectCategory;
  longName: string;
  shortName: string;
  color: string;
}

export type LeafStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'INTERRUPTED' | 'STOPPED' | 'CANCELLED' | 'IN_PROGRESS';

export type DiagnosticKind = 'interrupted' | 'adhoc' | 'debug' | 'excluded';

export interface ProjectScopeOption {
  id: string;
  kind: 'governed' | 'observed';
  /** Granular scope derivation for honest observed-only UI labeling & comparability disclosure (ST-01). */
  scopeKind?: 'governed' | 'attributed' | 'launch_name' | 'all_observed';
  /** True when heterogeneous launches (different names without shared scope attributes) are grouped together. */
  heterogeneous?: boolean;
  label: string;
  streamId: string | null;
  env: string | null;
  runType: string | null;
  declaredScope: string | null;
  cadenceConfigured: boolean;
  cadenceMinutes: number | null;
  graceMinutes: number | null;
  criticalPassRate: number | null;
  attentionDropPp: number | null;
  scopeTolerance: number;
  launchCount: number;
  qualifiedCount: number;
}

export interface ProjectLaunchSummary {
  launchId: number;
  uuid: string;
  name: string;
  number: number;
  status: LaunchStatus;
  mode: 'DEFAULT' | 'DEBUG';
  startTime: string;
  endTime: string | null;
  wallClockDurationMs: number | null;
  hasRetries: boolean;
  rerun: boolean;
  attributes: RpAttribute[];
  env: string | null;
  runType: string | null;
  declaredScope: string | null;
  streamAttr: string | null;
  build: string | null;
  counts: Counts;
  passRate: number | null;
  nativeDefects: DefectCounts;
  qualified: boolean;
  diagnosticKind: DiagnosticKind | null;
  excludedReason: string | null;
  scopeId: string;
  streamId: string | null;
}

export interface GovernedStreamParity {
  streamId: string;
  name: string;
  environment: string;
  team: string;
  healthState: HealthState;
  reportingCoverage: 'counted' | 'overdue' | 'incomplete' | 'no-result' | 'unavailable';
  executionSignal: 'interrupted' | 'setup-failure' | 'no-cases' | null;
  latestLaunchId: number | null;
  latestStatus: LaunchStatus | null;
  latestFinishedAt: string | null;
  latestCounts: Counts | null;
  latestPassRate: number | null;
  previousLaunchId: number | null;
  previousPassRate: number | null;
  changePp: number | null;
  changeConfidence: 'normal' | 'low' | null;
  criticalPassRate: number;
  cadenceMinutes: number;
  graceMinutes: number;
  freshnessState: 'fresh' | 'due' | 'stale' | 'missing';
  ageMinutes: number | null;
  excludedCount: number;
  runningLaunchId: number | null;
  scanIncomplete: boolean;
}

export interface ReportingGapInfo {
  gapId: string;
  date: string;
  scopeId: string;
  expectedAt: string;
  cadenceHours: number;
  graceHours: number;
  detail: string;
}

export interface ProjectOverviewDto {
  collectedAt: string;
  project: string;
  rpBaseUrl: string;
  rpVersion: string;
  viewer: {
    login: string;
    displayName: string;
    assignedProjects: string[];
    governedProjects: string[];
  };
  governance: {
    configured: boolean;
    streams: GovernedStreamParity[];
  };
  scopes: ProjectScopeOption[];
  defaultScopeId: string;
  defectSubtypes: Record<string, DefectSubtypeInfo>;
  launches: ProjectLaunchSummary[];
  runningLaunches: ProjectLaunchSummary[];
  gapsByScope: Record<string, ReportingGapInfo[]>;
  scanIncomplete: boolean;
  /** Total available DEFAULT launches reported by ReportPortal `page.totalElements` (ST-01 bounded retrieval disclosure). */
  totalAvailableLaunches?: number | null;
  /** Non-sensitive per-project feature flags (canonical V3 contract field). */
  features?: ProjectSearchCapabilitiesDto;
  /** Alias mirroring `features` for capability discovery. */
  capabilities?: ProjectSearchCapabilitiesDto;
  warnings: string[];
}

export interface RetryAttemptInfo {
  id: number;
  status: string;
  startTime: string;
  endTime: string | null;
  durationMs: number | null;
}

export interface ExternalIssueRef {
  ticketId: string;
  url?: string;
  btsProject?: string;
}

export interface ItemDefectInfo {
  locator: string;
  typeRef: DefectCategory | 'UNCLASSIFIED';
  shortName: string;
  longName: string;
  color: string;
  comment?: string;
  autoAnalyzed?: boolean;
  externalIssues: ExternalIssueRef[];
}

export interface LeafTestItem {
  itemId: number;
  uuid: string;
  launchId: number;
  name: string;
  displayName: string;
  type: string;
  status: LeafStatus;
  testCaseId: string | null;
  testCaseHash: number | null;
  codeRef: string | null;
  parameters: Array<{ key?: string; value: string }>;
  paramsLabel: string;
  pathItemIds: number[];
  suitePath: string;
  startTime: string;
  endTime: string | null;
  finalDurationMs: number | null;
  priorAttemptsDurationMs: number;
  cumulativeDurationMs: number | null;
  retryOverheadMs: number;
  attemptCount: number;
  hasRetries: boolean;
  firstAttemptStatus: LeafStatus;
  retryRecovered: boolean;
  retryExhausted: boolean;
  retries: RetryAttemptInfo[];
  /** Multi-value item-only attributes (never inherited launch attributes). */
  attributes: Record<string, string[]>;
  /** Item-only bare (keyless) tags (additive V3 field). */
  tags?: string[];
  defect: ItemDefectInfo | null;
  /** True when RP auto-assigned `ti*` on a SKIPPED item was withheld (PD-DI-05). */
  autoTiSuppressed?: boolean;
  /** Full-launch cardinality of exact `testCaseId` computed BEFORE any UI/component filter (AUDIT-09). */
  launchCardinality: number;
  isAmbiguousInLaunch: boolean;
}

export type FailureLifecycle =
  | 'passed_to_failed'
  | 'reintroduced'
  | 'persistent'
  | 'recovered'
  | 'candidate_only'
  | 'ambiguous'
  | 'unknown_history'
  | 'passing'
  | 'skipped'
  | 'interrupted';

export interface HistoryStripCell {
  launchId: number;
  date: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED' | 'INTERRUPTED' | 'ABSENT' | 'AMBIGUOUS';
  itemId: number | null;
  retryCount: number;
  durationMs: number | null;
  ambiguousCount: number;
}

export interface EnrichedLeafItem extends LeafTestItem {
  lifecycle: FailureLifecycle;
  lifecycleReason: string;
  /**
   * True when comparable cohort runs exist strictly before baseline, yet full cohort history
   * could not be retrieved for this failed item (e.g., partial/capped/failed page retrieval).
   * The known baseline-to-candidate transition is preserved, but earlier lifecycle (such as
   * Reintroduced vs first-seen Passed → Failed, or exact failure streak) cannot be confirmed.
   */
  historyIncomplete?: boolean;
  consecutiveFailures: number;
  observedHistoryRuns: number;
  baselineItemId: number | null;
  baselineStatus: LeafStatus | null;
  baselineDurationMs: number | null;
  durDeltaMs: number | null;
  durDeltaWithheld: boolean;
  errorExcerpt: string | null;
  history: HistoryStripCell[];
}

export interface HistoryRetrievalStatus {
  complete: boolean;
  pagesFetched: number;
  totalPages: number;
  failedItemsCovered: number;
  failedItemsRequested: number;
  cappedByMaxPages: boolean;
  failedPages: number[];
}

export interface LaunchReconciliationCheck {
  paginationComplete: boolean;
  pagesFetched: number;
  totalPages: number;
  distinctLeafCount: number;
  expectedTotal: number;
  leafCounts: {
    passed: number;
    failed: number;
    skipped: number;
    interrupted: number;
    other: number;
  };
  nativeCounts: Counts;
  interruptedFoldedIntoFailed: number;
  skippedWithAutoTi: number;
  reconciled: boolean;
  warnings: string[];
}

export interface ComparisonEligibility {
  status: 'eligible' | 'low' | 'ineligible';
  allowOfficialDelta: boolean;
  title: string;
  reason: string;
  volumeDeltaPct: number | null;
  isIncompleteCandidate: boolean;
  isIncompleteBaseline: boolean;
  isCrossScope: boolean;
  officialDeltaPp: number | null;
}

export interface AttributeDimensionSummary {
  key: string;
  label: string;
  distinctAttributed: number;
  distinctUnattributed: number;
  overlappingItems: number;
  totalDistinct: number;
  coveragePct: number;
  values: string[];
}

export interface DimensionGroupRow {
  key: string;
  label: string;
  isUnattributed: boolean;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  interrupted: number;
  passRate: number | null;
  deltaPp: number | null;
  regressed: number;
  reintroduced: number;
  persistent: number;
  candidateOnly: number;
  recovered: number;
  unknownHistory: number;
  ambiguous: number;
  retryRecovered: number;
  retryExhausted: number;
  failedDefects: Record<string, number>;
}

export interface DimensionGroupCollection {
  dimension: string;
  rows: DimensionGroupRow[];
  distinctAttributed: number;
  distinctUnattributed: number;
  overlappingItems: number;
  bucketSum: number;
  totalDistinct: number;
}

export interface FailedTriageSummary {
  totalFailedLeaves: number;
  investigatedCount: number;
  toInvestigateCount: number;
  unclassifiedCount: number;
  skippedAutoTiCount: number;
  byCategory: Record<DefectCategory | 'UNCLASSIFIED', number>;
  bySubtype: Array<{
    locator: string;
    typeRef: DefectCategory | 'UNCLASSIFIED';
    shortName: string;
    longName: string;
    color: string;
    count: number;
  }>;
}

export interface RetrySummary {
  retriedCases: number;
  retryRecovered: number;
  retryExhausted: number;
  firstAttemptPassed: number;
  firstAttemptPassRate: number | null;
  finalPassRate: number | null;
  totalRetryOverheadMs: number;
  sumFinalAttemptMs: number;
  sumCumulativeAttemptMs: number;
}

export interface LaunchAnalysisDto {
  collectedAt: string;
  project: string;
  launch: ProjectLaunchSummary;
  baseline: ProjectLaunchSummary | null;
  eligibility: ComparisonEligibility;
  reconciliation: LaunchReconciliationCheck;
  baselineReconciliation: LaunchReconciliationCheck | null;
  retrySummary: RetrySummary;
  failedTriage: FailedTriageSummary;
  dimensions: AttributeDimensionSummary[];
  defaultGroupBy: string;
  groupsByDimension: Record<string, DimensionGroupCollection>;
  items: EnrichedLeafItem[];
  hasExternalIssues: boolean;
  hasRetries: boolean;
  historyCohortSize: number;
  historyRetrieval?: HistoryRetrievalStatus;
  warnings: string[];
}

export type CompareRowCategory =
  | 'passed_to_failed'
  | 'failed_to_passed'
  | 'failed_to_failed'
  | 'passed_to_skipped'
  | 'skipped_to_passed'
  | 'skipped_to_failed'
  | 'failed_to_skipped'
  | 'unchanged_passed'
  | 'unchanged_skipped'
  | 'interrupted_outcome'
  | 'candidate_only'
  | 'baseline_only'
  | 'unobserved_incomplete'
  | 'missing_identity'
  | 'ambiguous';

export interface CompareDiffRow {
  rowId: string;
  isUniqueMatch: boolean;
  transitionKey: string | null;
  category: CompareRowCategory;
  categoryLabel: string;
  testCaseId: string | null;
  testCaseHash: number | null;
  matchBasis: string;
  hashOnlyDiagnostic: boolean;
  displayName: string;
  name: string;
  suitePath: string;
  attributes: Record<string, string[]>;
  baseItems: LeafTestItem[];
  candItems: LeafTestItem[];
  durDeltaMs: number | null;
  durDeltaWithheld: boolean;
}

export interface TransitionMatrix3x3 {
  PASSED: { PASSED: number; FAILED: number; SKIPPED: number };
  FAILED: { PASSED: number; FAILED: number; SKIPPED: number };
  SKIPPED: { PASSED: number; FAILED: number; SKIPPED: number };
}

export interface CompareDto {
  collectedAt: string;
  project: string;
  baseline: ProjectLaunchSummary;
  candidate: ProjectLaunchSummary;
  baselineCheck: LaunchReconciliationCheck;
  candidateCheck: LaunchReconciliationCheck;
  eligibility: ComparisonEligibility;
  confidence: {
    uniqueMatchedCount: number;
    ambiguousGroupCount: number;
    ambiguousBaseRecords: number;
    ambiguousCandRecords: number;
    missingIdentityBase: number;
    missingIdentityCand: number;
    hashOnlyDiagnosticPairs: number;
    hashCollisionPairsSeparated: number;
    candidateOnlyCount: number;
    baselineOnlyCount: number;
    unobservedIncompleteCount: number;
    interruptedOutcomeCount?: number;
    /** Exact 1:1 native testCaseId matches observed in candidate (3x3 matrix + outside-matrix interrupted outcomes). */
    exactMatchedObservedCount?: number;
  };
  matrix: TransitionMatrix3x3;
  dimensions: AttributeDimensionSummary[];
  rows: CompareDiffRow[];
  warnings: string[];
}

export interface ItemLogEntry {
  id: number;
  time: string;
  level: string;
  message: string;
  /** True when `message` was truncated by bounded log preview caps (Decision 3f). */
  truncated?: boolean;
}

export interface EvidenceHistoryEntry {
  launchId: number;
  launchName: string;
  date: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED' | 'INTERRUPTED' | 'ABSENT' | 'AMBIGUOUS';
  itemId: number | null;
  durationMs: number | null;
  retryCount: number;
  ambiguousInRun: boolean;
  records: Array<{
    itemId: number;
    status: string;
    paramsLabel: string;
    durationMs: number | null;
    pathItemIds: number[];
  }>;
}

export interface ItemEvidenceDto {
  schemaVersion?: '3.0';
  mode?: 'full' | 'search_preview';
  collectedAt: string;
  project: string;
  launchId: number;
  physicalKey?: string;
  item: LeafTestItem;
  launchContext?: ItemEvidenceLaunchContextDto;
  ambiguousLaunchRecords: LeafTestItem[];
  baselineLaunchId: number | null;
  baselineStatus?: EvidenceBaselineStatus;
  baselineRecords: LeafTestItem[];
  logsStatus?: 'loaded' | 'empty' | 'unavailable';
  logsLimitApplied?: number;
  logsTotalCount?: number | null;
  logsTruncated?: boolean;
  logsOrder?: 'desc';
  logs: ItemLogEntry[];
  history: EvidenceHistoryEntry[];
  historyMeta: {
    depthRequested: number;
    filteredToCohort: boolean;
    hashCollisionFilteredCount: number;
    exactIdUsed: boolean;
    cohortRunsChecked: number;
  };
  nativeItemUrl?: string;
  nativeLaunchUrl?: string;
}

export interface HistoryMatrixColumn {
  kind: 'run' | 'incomplete';
  launchId: number;
  date: string;
  name: string;
  status: LaunchStatus;
  total: number;
  failed: number;
  passRate: number | null;
  paginationComplete: boolean;
}

export interface HistoryMatrixCell {
  launchId: number;
  kind: 'run' | 'incomplete' | 'na';
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  interrupted: number;
  passRate: number | null;
  failShare: number | null;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface HistoryMatrixRow {
  key: string;
  label: string;
  isUnattributed: boolean;
  cells: HistoryMatrixCell[];
}

export interface HistoryMatrixDto {
  collectedAt: string;
  project: string;
  groupBy: string;
  requestedLaunchIds: number[];
  loadedLaunchIds: number[];
  partialCohort: boolean;
  partialLaunchIds: number[];
  columns: HistoryMatrixColumn[];
  rows: HistoryMatrixRow[];
  warnings: string[];
}

export interface LaunchDurationPoint {
  launchId: number;
  name: string;
  date: string;
  wallClockDurationMs: number;
  sumFinalAttemptMs: number;
  sumCumulativeAttemptMs: number;
  retryOverheadMs: number;
  totalCases: number;
  failedCases: number;
}

export interface StabilityCaseRow {
  testCaseId: string;
  displayName: string;
  name: string;
  suitePath: string;
  attributes: Record<string, string[]>;
  observations: number;
  ambiguousRuns: number;
  flips: number;
  isFlakyCandidate: boolean;
  insufficientHistory: boolean;
  anchorItemId: number | null;
  anchorPathItemIds: number[];
  anchorStatus: LeafStatus | null;
  anchorFinalDurationMs: number | null;
  anchorCumulativeDurationMs: number | null;
  anchorRetryOverheadMs: number;
  anchorAttemptCount: number;
  anchorRetryRecovered: boolean;
  anchorRetryExhausted: boolean;
  anchorFirstAttemptStatus: LeafStatus | null;
  cohortRetryRecoveredRuns: number;
  cohortRetryExhaustedRuns: number;
  cohortTotalRetryOverheadMs: number;
  medianFinalDurationMs: number | null;
  durationSamples: number;
  durationDeltaMs: number | null;
  durationRatio: number | null;
  isDurationRegressed: boolean;
  history: HistoryStripCell[];
}

export interface StabilityDto {
  collectedAt: string;
  project: string;
  anchorLaunchId: number;
  requestedLaunchIds: number[];
  loadedLaunchIds: number[];
  qualifiedRunsAnalyzed: number;
  minObservationsRequired: number;
  partialCohort: boolean;
  partialLaunchIds: number[];
  dimensions: AttributeDimensionSummary[];
  launchDurations: LaunchDurationPoint[];
  medianLaunchWallClockMs: number | null;
  /** Full unfiltered anchor-launch retry & attempt summary (including missing/ambiguous-ID leaves). */
  anchorRetrySummary?: RetrySummary | null;
  cases: StabilityCaseRow[];
  missingIdExcludedCount: number;
  ambiguousExcludedCount: number;
  warnings: string[];
}
