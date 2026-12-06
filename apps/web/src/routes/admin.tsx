import { createFileRoute } from "@tanstack/react-router";
import { AdminPage } from "../experience/pages/AdminPage";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Review queue | MeanTime" }] }),
  // The queue tab the console nav points at. Unknown values fall back to "all".
  validateSearch: (search: Record<string, unknown>): { section?: string } => ({
    section: typeof search.section === "string" && search.section !== "all" ? search.section : undefined,
  }),
  component: AdminPage,
});
