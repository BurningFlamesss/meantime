import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/advertiser/analytics")({
  // The studio links here with ?campaign=<id> to preselect a campaign.
  validateSearch: (search: Record<string, unknown>): { campaign?: string } => ({
    campaign:
      typeof search.campaign === "string" ? search.campaign.slice(0, 64) : undefined,
  }),
  component: lazyRouteComponent(
    () => import("../experience/pages/AdvertiserAnalyticsPage"),
    "AdvertiserAnalyticsPage",
  ),
});
