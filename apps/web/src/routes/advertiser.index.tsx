import { createFileRoute } from "@tanstack/react-router";
import { AdvertiserPage } from "../experience/pages/AdvertiserPage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/advertiser/")({
  // Notifications link here with ?pay=<campaignId> to open the top-up form
  // for an approved campaign that is waiting on funds; ?campaign=<id> opens a
  // saved campaign in the studio (from Campaign insights, for example).
  validateSearch: (search: Record<string, unknown>): { pay?: string; campaign?: string } => ({
    pay: typeof search.pay === "string" ? search.pay.slice(0, 64) : undefined,
    campaign:
      typeof search.campaign === "string" && UUID.test(search.campaign)
        ? search.campaign.toLowerCase()
        : undefined,
  }),
  component: AdvertiserPage,
});
