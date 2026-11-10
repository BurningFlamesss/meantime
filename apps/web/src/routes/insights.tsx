import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/insights")({
  component: lazyRouteComponent(
    () => import("../experience/pages/InsightsPage"),
    "InsightsPage",
  ),
});
