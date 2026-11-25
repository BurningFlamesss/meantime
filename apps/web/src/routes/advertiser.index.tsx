import { createFileRoute, lazyRouteComponent } from "@tanstack/react-router";

export const Route = createFileRoute("/advertiser/")({
  component: lazyRouteComponent(
    () => import("../experience/pages/AdvertiserPage"),
    "AdvertiserPage",
  ),
});
