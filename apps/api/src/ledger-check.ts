import { sql } from "drizzle-orm";
import { ledgerEntries, type Db } from "@meantime/shared/db";
import type { FastifyBaseLogger } from "fastify";
import type { AppContext } from "./context.js";
import { sendOpsAlertEmail } from "./email.js";
import { logFraud } from "./fraud/trust.js";
import type { LedgerTx } from "./ledger.js";

/**
 * Ledger reconciliation, shared by `pnpm db:check`, `GET /admin/ledger/reconcile`
 * and the scheduled check below. Every posting is a balanced pair, so the
 * whole ledger, and every transaction group within it, must sum to exactly
 * zero.
 */
export interface LedgerReconciliation {
  balanced: boolean;
  totalEntries: number;
  overallSumMicro: string;
  unbalancedGroupCount: number;
  unbalancedGroups: { referenceType: string | null; referenceId: string | null; count: number; totalMicro: string }[];
  byType: { entryType: string; count: number; totalMicro: string }[];
}

// The three queries must read one snapshot, or a posting committed between
// them could look like an imbalance. Read-only also guarantees the check can
// never write to the books it is auditing.
const SNAPSHOT = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

async function reconcileIn(tx: LedgerTx): Promise<LedgerReconciliation> {
  const [overall] = await tx
    .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
    .from(ledgerEntries);
  const total = BigInt(overall?.total ?? "0");

  const byType = await tx
    .select({
      entryType: ledgerEntries.entryType,
      count: sql<string>`count(*)`,
      total: sql<string>`sum(${ledgerEntries.amountMicro})`,
    })
    .from(ledgerEntries)
    .groupBy(ledgerEntries.entryType)
    .orderBy(ledgerEntries.entryType);

  const unbalanced = await tx
    .select({
      referenceType: ledgerEntries.referenceType,
      referenceId: ledgerEntries.referenceId,
      count: sql<string>`count(*)`,
      total: sql<string>`sum(${ledgerEntries.amountMicro})`,
    })
    .from(ledgerEntries)
    .groupBy(ledgerEntries.referenceType, ledgerEntries.referenceId)
    .having(sql`sum(${ledgerEntries.amountMicro}) <> 0`);

  return {
    balanced: total === 0n && unbalanced.length === 0,
    totalEntries: byType.reduce((n, row) => n + Number(row.count), 0),
    overallSumMicro: total.toString(),
    unbalancedGroupCount: unbalanced.length,
    unbalancedGroups: unbalanced.map((g) => ({
      referenceType: g.referenceType,
      referenceId: g.referenceId,
      count: Number(g.count),
      totalMicro: g.total,
    })),
    byType: byType.map((r) => ({ entryType: r.entryType, count: Number(r.count), totalMicro: r.total })),
  };
}

export async function reconcileLedger(db: Db): Promise<LedgerReconciliation> {
  return db.transaction(reconcileIn, SNAPSHOT);
}

/* ------------------------------------------------------- scheduled check */

/** The latest scheduled (or on-demand) result, for the admin overview. */
export interface LedgerCheckStatus {
  checkedAt: string;
  balanced: boolean | null;
  unbalancedGroupCount: number;
  overallSumMicro: string;
  /** Set when the check itself failed (database down, timeout). */
  error?: string;
}

let lastStatus: LedgerCheckStatus | null = null;
let lastAlertAt = 0;
let lastAlertedBalanced = true;

export function lastLedgerCheck(): LedgerCheckStatus | null {
  return lastStatus;
}

export function recordLedgerCheck(result: LedgerReconciliation): void {
  lastStatus = {
    checkedAt: new Date().toISOString(),
    balanced: result.balanced,
    unbalancedGroupCount: result.unbalancedGroupCount,
    overallSumMicro: result.overallSumMicro,
  };
}

// Several API instances may share one database. A transaction-scoped
// advisory lock lets exactly one of them run each check; the others skip.
// The key is arbitrary but fixed ("MTLC").
const LOCK_KEY = 0x4d544c43;

// While the books stay unbalanced, remind once a day instead of every run.
const REALERT_MS = 24 * 60 * 60 * 1000;

const FIRST_RUN_DELAY_MS = 60_000;

async function runScheduledCheck(ctx: AppContext, log: FastifyBaseLogger): Promise<void> {
  let result: LedgerReconciliation | null;
  try {
    result = await ctx.db.transaction(async (tx) => {
      const lock = await tx.execute<{ locked: boolean }>(
        sql`select pg_try_advisory_xact_lock(${LOCK_KEY}) as locked`,
      );
      if (lock.rows[0]?.locked !== true) return null;
      return reconcileIn(tx);
    }, SNAPSHOT);
  } catch (err) {
    const code = err instanceof Error && "code" in err ? String(err.code) : "unknown";
    lastStatus = {
      checkedAt: new Date().toISOString(),
      balanced: null,
      unbalancedGroupCount: 0,
      overallSumMicro: "0",
      error: code,
    };
    log.error({ code }, "ledger check could not run");
    return;
  }
  if (!result) return; // Another instance holds the lock this round.

  recordLedgerCheck(result);
  if (result.balanced) {
    if (!lastAlertedBalanced) log.info("ledger check: books balance again");
    lastAlertedBalanced = true;
    return;
  }

  // Reference ids identify ledger postings, not people, so they are safe to
  // log. A handful is enough to start an investigation.
  const sample = result.unbalancedGroups.slice(0, 20);
  log.fatal(
    { overallSumMicro: result.overallSumMicro, unbalancedGroupCount: result.unbalancedGroupCount, sample },
    "ledger check FAILED: the books do not balance",
  );

  const now = Date.now();
  if (lastAlertedBalanced || now - lastAlertAt >= REALERT_MS) {
    lastAlertedBalanced = false;
    lastAlertAt = now;
    await logFraud(ctx.db, {
      severity: "critical",
      rule: "ledger_unbalanced",
      detail: {
        overallSumMicro: result.overallSumMicro,
        unbalancedGroupCount: result.unbalancedGroupCount,
        sample,
      },
    }).catch(() => log.error("ledger check: could not write the fraud log"));
    if (ctx.env.OPS_ALERT_EMAIL) {
      await sendOpsAlertEmail(ctx.env, ctx.env.OPS_ALERT_EMAIL, {
        subject: "MeanTime: the ledger does not balance",
        heading: "The ledger check failed",
        paragraphs: [
          `The ledger sums to ${result.overallSumMicro} µ$ with ${result.unbalancedGroupCount} unbalanced transaction group(s).`,
          "Hold payout settlement until it is explained. Run `pnpm db:check` on the server for the full list, or open the operator queue.",
        ],
      });
    }
  }
}

/**
 * Start the in-process ledger check: once a minute after boot, then every
 * LEDGER_CHECK_INTERVAL_MINUTES. Timers are unref'd so they never keep the
 * process alive on shutdown. Returns a stop function.
 */
export function startLedgerCheck(ctx: AppContext, log: FastifyBaseLogger): () => void {
  const minutes = ctx.env.LEDGER_CHECK_INTERVAL_MINUTES;
  if (minutes <= 0) {
    log.info("ledger check disabled (LEDGER_CHECK_INTERVAL_MINUTES=0)");
    return () => {};
  }
  let running = false;
  const tick = () => {
    if (running) return; // A slow check never overlaps the next one.
    running = true;
    void runScheduledCheck(ctx, log).finally(() => {
      running = false;
    });
  };
  let interval: NodeJS.Timeout | null = null;
  const first = setTimeout(() => {
    tick();
    interval = setInterval(tick, minutes * 60_000);
    interval.unref();
  }, FIRST_RUN_DELAY_MS);
  first.unref();
  return () => {
    clearTimeout(first);
    if (interval) clearInterval(interval);
  };
}
