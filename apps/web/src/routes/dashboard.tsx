import { createFileRoute } from "@tanstack/react-router";
import { DashboardPage } from "../experience/pages/DashboardPage";

export const Route = createFileRoute("/dashboard")({
  head: () => ({ meta: [{ title: "Overview | MeanTime" }] }),
  component: DashboardPage,
});
