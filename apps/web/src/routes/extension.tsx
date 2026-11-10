import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/extension")({
  component: lazyRouteComponent(
    () => import("../experience/pages/ExtensionPage"),
    "ExtensionPage",
  ),
});
