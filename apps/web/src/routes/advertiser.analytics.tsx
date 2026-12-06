import { createFileRoute } from "@tanstack/react-router";
import { AdvertiserAnalyticsPage } from "../experience/pages/AdvertiserAnalyticsPage";

export const Route = createFileRoute("/advertiser/analytics")({
  head: () => ({ meta: [{ title: "Campaign analytics | MeanTime" }] }),
  // The studio links here with ?campaign=<id> to preselect a campaign.
  validateSearch: (search: Record<string, unknown>): { campaign?: string } => ({
    campaign:
      typeof search.campaign === "string" ? search.campaign.slice(0, 64) : undefined,
  }),
  component: AdvertiserAnalyticsPage,
});
