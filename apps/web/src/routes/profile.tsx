import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "../experience/pages/ProfilePage";

export const Route = createFileRoute("/profile")({
  head: () => ({ meta: [{ title: "Profile | MeanTime" }] }),
  component: ProfilePage,
});
