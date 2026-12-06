import { createFileRoute } from "@tanstack/react-router";
import { ExtensionPage } from "../experience/pages/ExtensionPage";

export const Route = createFileRoute("/extension")({
  head: () => ({ meta: [{ title: "Extension preview | MeanTime" }] }),
  component: ExtensionPage,
});
