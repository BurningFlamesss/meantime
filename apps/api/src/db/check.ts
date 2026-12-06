import { createDb } from "@meantime/shared/db";
import { loadEnv } from "../env.js";
import { reconcileLedger } from "../ledger-check.js";

/**
 * Ledger reconciliation. Every posting is a balanced pair, so the sum of every
 * row in `ledger_entries` must be exactly zero. The API runs the same check on
 * a schedule (LEDGER_CHECK_INTERVAL_MINUTES); this script is the manual or
 * crontab form. A non-zero exit means the books do not balance and no payout
 * should be settled until they do.
 */
async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDb(env.DATABASE_URL);
  const result = await reconcileLedger(db);

  console.log(`ledger entries: ${result.totalEntries}`);
  for (const row of result.byType) {
    console.log(`  ${row.entryType}: ${row.totalMicro} µ$ (${row.count} rows)`);
  }

  if (result.unbalancedGroupCount > 0) {
    console.error(`\nFAIL: found ${result.unbalancedGroupCount} unbalanced transaction group(s):`);
    for (const group of result.unbalancedGroups) {
      console.error(
        `  ${group.referenceType ?? "null"}:${group.referenceId ?? "null"} has ${group.count} entries summing to ${group.totalMicro} µ$`,
      );
    }
    process.exit(1);
  }

  if (!result.balanced) {
    console.error(`\nFAIL: ledger sums to ${result.overallSumMicro} µ$ instead of 0.`);
    process.exit(1);
  }
  console.log("\nOK: ledger is zero-sum across all accounts and per transaction.");
  process.exit(0);
}

void main();
