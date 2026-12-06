import { createFileRoute } from "@tanstack/react-router";
import { ReferralsPage } from "../experience/pages/ReferralsPage";

export const Route = createFileRoute("/referrals")({
  head: () => ({ meta: [{ title: "Referrals | MeanTime" }] }),
  component: ReferralsPage,
});
