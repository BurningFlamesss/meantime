import { createFileRoute, redirect } from "@tanstack/react-router";

// Two-step sign-in moved into the profile page. Older emails and bookmarks
// still point here.
export const Route = createFileRoute("/security")({
  beforeLoad: () => {
    throw redirect({ to: "/profile", replace: true });
  },
});
