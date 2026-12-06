import { createFileRoute, Outlet } from "@tanstack/react-router";

/**
 * Layout for `/advertiser/*`. The studio itself is the index route
 * (`advertiser.index.tsx`); analytics is a child. Without this Outlet the
 * child route rendered nothing and `/advertiser/analytics` showed the studio.
 */
export const Route = createFileRoute("/advertiser")({
  head: () => ({ meta: [{ title: "Advertiser studio | MeanTime" }] }),
  component: () => <Outlet />,
});
