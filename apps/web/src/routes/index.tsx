import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "../experience/pages/HomePage";

export const Route = createFileRoute("/")({
  component: HomePage,
});
