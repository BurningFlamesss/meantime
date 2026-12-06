import { createFileRoute } from "@tanstack/react-router";
import { SimulatorPage } from "../experience/pages/SimulatorPage";

export const Route = createFileRoute("/simulator")({
  head: () => ({ meta: [{ title: "Simulator | MeanTime" }] }),
  component: SimulatorPage,
});
