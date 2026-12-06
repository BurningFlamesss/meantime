import { and, eq, sql, type SQL } from "drizzle-orm";
import { clickEvents } from "@meantime/shared/db";

/**
 * Clicks that count toward a campaign's CTR: those whose lease settled into
 * an earned (verified) impression. `/ads/click` accepts a click before the
 * telemetry batch lands, so a click on a lease that never became a verified
 * view stays recorded but is never reported to the advertiser.
 */
export function countedClicksFor(campaignId: string): SQL | undefined {
  return and(
    eq(clickEvents.campaignId, campaignId),
    sql`exists (select 1 from impressions i where i.lease_id = ${clickEvents.leaseId} and i.earned)`,
  );
}
