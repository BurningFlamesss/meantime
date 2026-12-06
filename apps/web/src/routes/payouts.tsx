import { createFileRoute } from "@tanstack/react-router";
import { PayoutsPage } from "../experience/pages/PayoutsPage";

export const Route = createFileRoute("/payouts")({
  head: () => ({ meta: [{ title: "Payouts | MeanTime" }] }),
  component: PayoutsPage,
});
