import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/** The signed-out banner shared by every public page: a quiet note, not a wall. */
export function GuestNote({ children, testId = "guest-note" }: { children: ReactNode; testId?: string }) {
  return (
    <aside className="extension-guest-note" aria-label="Guest preview" data-testid={testId}>
      <p>{children}</p>
      <div>
        <Link to="/sign-up" className="button primary" title="Create a free account">
          Create account
        </Link>
        <Link to="/sign-in" className="button" title="Sign in to your account">
          Sign in
        </Link>
      </div>
    </aside>
  );
}
