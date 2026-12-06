import type { FastifyBaseLogger } from "fastify";
import type { AppContext } from "./context.js";
import { sendOpsAlertEmail } from "./email.js";
import { logFraud } from "./fraud/trust.js";
import { onModerationOutage, OUTAGE_THRESHOLD, type OutageAction } from "./moderation/outage.js";

/**
 * Turn Laya outage transitions into an error log, a warning-level
 * `moderation_unavailable` fraud-log row and an email to OPS_ALERT_EMAIL.
 * Nothing here touches moderation decisions: during an outage every
 * submission already waits for an admin as `needs_review`.
 * Returns a function that unregisters the sink.
 */
export function startModerationAlerts(ctx: AppContext, log: FastifyBaseLogger): () => void {
  if (!ctx.env.LAYA_ENABLED) return () => {};
  return onModerationOutage((action) => {
    void announce(ctx, log, action);
  });
}

async function announce(ctx: AppContext, log: FastifyBaseLogger, action: OutageAction): Promise<void> {
  if (action.kind === "recovered") {
    log.info({ downForMs: action.downForMs }, "moderation: Laya answers again");
    return;
  }

  const since = new Date(action.failingSince).toISOString();
  log.error(
    { consecutiveFailures: action.consecutiveFailures, reason: action.reason, since, reminder: action.reminder },
    "moderation: Laya is unavailable; new submissions wait for an admin",
  );
  await logFraud(ctx.db, {
    severity: "warning",
    rule: "moderation_unavailable",
    detail: { consecutiveFailures: action.consecutiveFailures, reason: action.reason, since },
  }).catch(() => log.error("moderation alert: could not write the fraud log"));
  if (!ctx.env.OPS_ALERT_EMAIL) return;
  await sendOpsAlertEmail(ctx.env, ctx.env.OPS_ALERT_EMAIL, {
    subject: action.reminder ? "MeanTime: Laya is still unavailable" : "MeanTime: Laya is unavailable",
    heading: "The moderation classifier is not answering",
    paragraphs: [
      `The last ${action.consecutiveFailures} classifier calls failed (latest: ${action.reason.replace("_", " ")}), starting ${since}. The alert fires after ${OUTAGE_THRESHOLD} in a row.`,
      "Nothing is approved or rejected automatically: every new campaign and task waits in the admin queue marked \"Laya unavailable\". Check the laya-serve process and LAYA_ENDPOINT.",
    ],
  }).catch(() => log.error("moderation alert: could not send the email"));
}
