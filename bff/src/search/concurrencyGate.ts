/**
 * Global non-blocking upstream search concurrency gate (`c = 1`, `queueMax = 0`).
 *
 * Implements the 3-state machine (`IDLE -> ACTIVE -> DRAIN_HOLD -> IDLE`) specified in
 * `CONCURRENCY_AND_ROLLOUT_V3.md §4.3` and resolved Decision `3c`:
 * - Clean upstream completion releases immediately (`ACTIVE -> IDLE`).
 * - Mid-flight client abort / call timeout / deadline expiry transitions to `DRAIN_HOLD`
 *   (default `3,000 ms` normal / `8,000 ms` heavy when `hadIattr` or `elapsedUpstreamMs >= 8,000 ms`)
 *   to avoid stacking orphaned PostgreSQL queries (`pg_stat_activity` cancellation is NOT assumed!).
 * - Privacy-safe `unknown_drain` counter and structured log event emitted on every abort hold.
 * - Graceful shutdown support (`beginShutdown` + `drainForShutdown`) for `SIGTERM` under Helm `Recreate`.
 */

export type ConcurrencyGateState = 'IDLE' | 'ACTIVE' | 'DRAIN_HOLD';

export type AbortCause = 'client_disconnect' | 'upstream_timeout' | 'deadline_exceeded';

export type SlotReleaseOutcome =
  | { kind: 'clean' }
  | {
      kind: 'aborted';
      abortCause: AbortCause;
      elapsedUpstreamMs: number;
      executionMode: string;
      hadIattr: boolean;
    };

export type TryAcquireResult =
  | {
      acquired: true;
      release: (outcome: SlotReleaseOutcome) => void;
    }
  | {
      acquired: false;
      reason: 'active' | 'drain_hold' | 'shutting_down';
      retryAfterSeconds: number;
      remainingHoldMs: number;
    };

export interface SearchConcurrencyGateOptions {
  maxConcurrent?: number;
  retryAfterSeconds?: number;
  abortDrainHoldMs?: number;
  abortDrainHoldHeavyMs?: number;
  heavyElapsedThresholdMs?: number;
  nowMs?: () => number;
  logger?: (entry: Record<string, unknown>) => void;
}

export interface DrainMetricsSnapshot {
  state: ConcurrencyGateState;
  activeCount: number;
  drainHoldUntilMs: number | null;
  shuttingDown: boolean;
  totalAcquired: number;
  totalBusyRejected: number;
  unknownDrainTotal: number;
  unknownDrainByCause: Record<string, number>;
}

export class SearchConcurrencyGate {
  private readonly maxConcurrent: number;
  private readonly retryAfterSeconds: number;
  private readonly abortDrainHoldMs: number;
  private readonly abortDrainHoldHeavyMs: number;
  private readonly heavyElapsedThresholdMs: number;
  private readonly nowMs: () => number;
  private readonly logger?: (entry: Record<string, unknown>) => void;

  private activeCount = 0;
  private drainHoldUntilMs = 0;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private shuttingDown = false;
  private idleWaiters: Array<() => void> = [];

  private totalAcquired = 0;
  private totalBusyRejected = 0;
  private unknownDrainTotal = 0;
  private readonly unknownDrainByCause = new Map<string, number>();

  constructor(opts: SearchConcurrencyGateOptions = {}) {
    this.maxConcurrent = Math.max(1, Math.floor(opts.maxConcurrent ?? 1));
    this.retryAfterSeconds = Math.max(1, Math.floor(opts.retryAfterSeconds ?? 2));
    this.abortDrainHoldMs = Math.max(0, Math.floor(opts.abortDrainHoldMs ?? 3_000));
    this.abortDrainHoldHeavyMs = Math.max(0, Math.floor(opts.abortDrainHoldHeavyMs ?? 8_000));
    this.heavyElapsedThresholdMs = Math.max(0, Math.floor(opts.heavyElapsedThresholdMs ?? 8_000));
    this.nowMs = opts.nowMs ?? (() => Date.now());
    this.logger = opts.logger;
  }

  private refreshHoldState(now: number): void {
    if (this.drainHoldUntilMs > 0 && now >= this.drainHoldUntilMs) {
      this.drainHoldUntilMs = 0;
      if (this.drainTimer) {
        clearTimeout(this.drainTimer);
        this.drainTimer = null;
      }
      this.notifyIdleIfReady(now);
    }
  }

  private notifyIdleIfReady(now: number): void {
    if (this.activeCount === 0 && (this.drainHoldUntilMs === 0 || now >= this.drainHoldUntilMs)) {
      const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
      for (const resolve of waiters) resolve();
    }
  }

  getState(): ConcurrencyGateState {
    const now = this.nowMs();
    this.refreshHoldState(now);
    if (this.activeCount > 0) return 'ACTIVE';
    if (this.drainHoldUntilMs > now) return 'DRAIN_HOLD';
    return 'IDLE';
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  tryAcquire(): TryAcquireResult {
    const now = this.nowMs();
    this.refreshHoldState(now);

    if (this.shuttingDown) {
      this.totalBusyRejected += 1;
      return {
        acquired: false,
        reason: 'shutting_down',
        retryAfterSeconds: Math.max(5, this.retryAfterSeconds),
        remainingHoldMs: 0,
      };
    }

    if (this.drainHoldUntilMs > now) {
      this.totalBusyRejected += 1;
      const remainingHoldMs = Math.max(1, this.drainHoldUntilMs - now);
      return {
        acquired: false,
        reason: 'drain_hold',
        retryAfterSeconds: Math.max(1, Math.ceil(remainingHoldMs / 1_000)),
        remainingHoldMs,
      };
    }

    if (this.activeCount >= this.maxConcurrent) {
      this.totalBusyRejected += 1;
      return {
        acquired: false,
        reason: 'active',
        retryAfterSeconds: this.retryAfterSeconds,
        remainingHoldMs: 0,
      };
    }

    this.activeCount += 1;
    this.totalAcquired += 1;
    let released = false;

    const release = (outcome: SlotReleaseOutcome): void => {
      if (released) return;
      released = true;
      this.activeCount = Math.max(0, this.activeCount - 1);
      const releaseNow = this.nowMs();

      if (outcome.kind === 'aborted') {
        const isHeavy = outcome.hadIattr || outcome.elapsedUpstreamMs >= this.heavyElapsedThresholdMs;
        const holdMs = isHeavy ? this.abortDrainHoldHeavyMs : this.abortDrainHoldMs;
        this.unknownDrainTotal += 1;
        const causeKey = `${outcome.abortCause}|iattr=${outcome.hadIattr ? '1' : '0'}`;
        this.unknownDrainByCause.set(causeKey, (this.unknownDrainByCause.get(causeKey) ?? 0) + 1);

        if (holdMs > 0) {
          const until = releaseNow + holdMs;
          if (until > this.drainHoldUntilMs) {
            this.drainHoldUntilMs = until;
            if (this.drainTimer) clearTimeout(this.drainTimer);
            this.drainTimer = setTimeout(() => {
              this.drainTimer = null;
              this.refreshHoldState(this.nowMs());
            }, holdMs);
            if (!this.shuttingDown && typeof this.drainTimer.unref === 'function') {
              this.drainTimer.unref();
            }
          }
        }

        // Strictly privacy-safe telemetry (zero query text, zero tag values, zero tokens).
        this.logger?.({
          ts: new Date(releaseNow).toISOString(),
          event: 'search_slot_drain_hold',
          drainOutcome: 'unknown_drain',
          abortCause: outcome.abortCause,
          holdMs,
          elapsedUpstreamMs: Math.max(0, Math.round(outcome.elapsedUpstreamMs)),
          executionMode: outcome.executionMode,
          hadIattr: outcome.hadIattr,
          unknownDrainTotal: this.unknownDrainTotal,
        });
      }

      this.notifyIdleIfReady(releaseNow);
    };

    return { acquired: true, release };
  }

  /** Marks server as draining so new searches immediately fail fast while active slot finishes. */
  beginShutdown(): void {
    this.shuttingDown = true;
  }

  /**
   * Waits for any active upstream search AND any active `DRAIN_HOLD` to reach `IDLE`,
   * bounded by `maxWaitMs` so Kubernetes `terminationGracePeriodSeconds` is honored.
   */
  async drainForShutdown(maxWaitMs: number): Promise<{ drainedCleanly: boolean; stateAtExit: ConcurrencyGateState }> {
    this.shuttingDown = true;
    const now = this.nowMs();
    this.refreshHoldState(now);
    if (this.activeCount === 0 && this.drainHoldUntilMs <= now) {
      return { drainedCleanly: true, stateAtExit: 'IDLE' };
    }

    const boundedWait = Math.max(0, Math.floor(maxWaitMs));
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        resolve();
      };
      this.idleWaiters.push(finish);
      const guard = setTimeout(() => {
        const idx = this.idleWaiters.indexOf(finish);
        if (idx >= 0) this.idleWaiters.splice(idx, 1);
        finish();
      }, boundedWait);
    });

    const finalState = this.getState();
    return { drainedCleanly: finalState === 'IDLE', stateAtExit: finalState };
  }

  getMetricsSnapshot(): DrainMetricsSnapshot {
    const now = this.nowMs();
    this.refreshHoldState(now);
    const byCause: Record<string, number> = {};
    for (const [k, v] of this.unknownDrainByCause.entries()) byCause[k] = v;
    return {
      state: this.getState(),
      activeCount: this.activeCount,
      drainHoldUntilMs: this.drainHoldUntilMs > now ? this.drainHoldUntilMs : null,
      shuttingDown: this.shuttingDown,
      totalAcquired: this.totalAcquired,
      totalBusyRejected: this.totalBusyRejected,
      unknownDrainTotal: this.unknownDrainTotal,
      unknownDrainByCause: byCause,
    };
  }

  dispose(): void {
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    this.drainHoldUntilMs = 0;
    const waiters = this.idleWaiters.splice(0, this.idleWaiters.length);
    for (const resolve of waiters) resolve();
  }
}
