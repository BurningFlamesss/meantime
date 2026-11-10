import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/referrals")({
  component: lazyRouteComponent(
    () => import("../experience/pages/ReferralsPage"),
    "ReferralsPage",
  ),
});
