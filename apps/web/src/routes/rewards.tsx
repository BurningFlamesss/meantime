import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/rewards")({
  component: lazyRouteComponent(
    () => import("../experience/pages/RewardsPage"),
    "RewardsPage",
  ),
});
