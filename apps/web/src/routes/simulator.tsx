import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/simulator")({
  component: lazyRouteComponent(
    () => import("../experience/pages/SimulatorPage"),
    "SimulatorPage",
  ),
});
