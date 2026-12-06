import { createFileRoute } from "@tanstack/react-router";
import { RewardsPage } from "../experience/pages/RewardsPage";

export const Route = createFileRoute("/rewards")({
  head: () => ({ meta: [{ title: "Rewards | MeanTime" }] }),
  component: RewardsPage,
});
