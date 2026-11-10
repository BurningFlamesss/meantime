import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/payouts")({
  component: lazyRouteComponent(
    () => import("../experience/pages/PayoutsPage"),
    "PayoutsPage",
  ),
});
