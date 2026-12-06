import { createFileRoute } from "@tanstack/react-router";
import { AuthForm } from "../lib/auth-form";

export const Route = createFileRoute("/sign-in")({
  head: () => ({ meta: [{ title: "Sign in | MeanTime" }] }),
  component: () => <AuthForm mode="sign-in" />,
});
