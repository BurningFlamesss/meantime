import { createFileRoute } from "@tanstack/react-router";
import { InsightsPage } from "../experience/pages/InsightsPage";

export const Route = createFileRoute("/insights")({
  head: () => ({ meta: [{ title: "Daily insights | MeanTime" }] }),
  component: InsightsPage,
});
