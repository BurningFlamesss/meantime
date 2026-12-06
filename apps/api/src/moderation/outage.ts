/**
 * Laya outage tracking. A Laya failure never changes a moderation outcome:
 * the caller still routes the item to `needs_review` (fail closed). What an
 * outage does change is that every new submission arrives in the admin queue
 * with a "Laya unavailable" flag, so operators need to hear about it before
 * the queue fills up. This module only counts; `moderation-alerts.ts` turns
 * its actions into a log line, a fraud-log row and an email.
 *
 * Detection is passive: it watches real classifier calls, so an outage with
 * no submissions in flight goes unnoticed until the next one, which is also
 * when it starts to matter.
 */

export type LayaFailure = "timeout" | "unreachable" | "http_error" | "malformed";

export type LayaOutcome = { ok: true } | { ok: false; reason: LayaFailure };

export interface OutageState {
  consecutiveFailures: number;
  down: boolean;
  /** When the current failure streak started (epoch ms). */
  failingSince: number | null;
  lastFailure: LayaFailure | null;
  lastAlertAt: number | null;
  lastOkAt: number | null;
}

export type OutageAction =
  | { kind: "alert"; consecutiveFailures: number; failingSince: number; reason: LayaFailure; reminder: boolean }
  | { kind: "recovered"; downForMs: number };

/** Three failures in a row: one slow call is noise, three is an outage. */
export const OUTAGE_THRESHOLD = 3;

/** While Laya stays down, remind once a day rather than on every call. */
export const OUTAGE_REALERT_MS = 24 * 60 * 60 * 1000;

export function initialOutageState(): OutageState {
  return {
    consecutiveFailures: 0,
    down: false,
    failingSince: null,
    lastFailure: null,
    lastAlertAt: null,
    lastOkAt: null,
  };
}

/** Pure transition: the next state, and what (if anything) to announce. */
export function stepOutage(
  state: OutageState,
  outcome: LayaOutcome,
  now: number,
  threshold = OUTAGE_THRESHOLD,
  realertMs = OUTAGE_REALERT_MS,
): { state: OutageState; action: OutageAction | null } {
  if (outcome.ok) {
    const action: OutageAction | null =
      state.down && state.failingSince !== null
        ? { kind: "recovered", downForMs: Math.max(0, now - state.failingSince) }
        : null;
    return { state: { ...initialOutageState(), lastOkAt: now }, action };
  }

  const failingSince = state.failingSince ?? now;
  const next: OutageState = {
    ...state,
    consecutiveFailures: state.consecutiveFailures + 1,
    failingSince,
    lastFailure: outcome.reason,
  };
  if (next.consecutiveFailures < threshold) return { state: next, action: null };

  const due = !state.down || state.lastAlertAt === null || now - state.lastAlertAt >= realertMs;
  if (!due) return { state: { ...next, down: true }, action: null };
  return {
    state: { ...next, down: true, lastAlertAt: now },
    action: {
      kind: "alert",
      consecutiveFailures: next.consecutiveFailures,
      failingSince,
      reason: outcome.reason,
      reminder: state.down,
    },
  };
}

/* ------------------------------------------------ process-wide tracker */
/* Each API instance tracks the calls it makes itself. */

let current = initialOutageState();
let listener: ((action: OutageAction, state: OutageState) => void) | null = null;

/** Called by the Laya client after every attempted call. */
export function reportLayaOutcome(outcome: LayaOutcome, now = Date.now()): void {
  const step = stepOutage(current, outcome, now);
  current = step.state;
  if (step.action && listener) listener(step.action, current);
}

/** Register the alert sink. Returns a function that removes it. */
export function onModerationOutage(fn: (action: OutageAction, state: OutageState) => void): () => void {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/** Snapshot for the admin overview. */
export function moderationServiceStatus(): {
  down: boolean;
  consecutiveFailures: number;
  failingSince: string | null;
  lastFailure: LayaFailure | null;
  lastOkAt: string | null;
} {
  return {
    down: current.down,
    consecutiveFailures: current.consecutiveFailures,
    failingSince: current.failingSince === null ? null : new Date(current.failingSince).toISOString(),
    lastFailure: current.lastFailure,
    lastOkAt: current.lastOkAt === null ? null : new Date(current.lastOkAt).toISOString(),
  };
}
