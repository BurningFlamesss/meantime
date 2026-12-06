import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useStore } from "./store";

export function Protected({ children }: { children: ReactNode }) {
  const { signedIn, loading, error, state, refresh } = useStore();
  if (loading) {
    return (
      <div className="loading-screen" data-testid="loading-screen">
        <span className="loading-mark" />
        <p>Loading your meantime…</p>
      </div>
    );
  }
  if (!signedIn) return <Navigate to="/sign-in" />;
  // A signed-in session with no state can only come from a failed load
  // (network, server error). Render a retry instead of an empty <main>; the
  // pages themselves bail out with `return null` when state is missing.
  if (!state) {
    return (
      <div className="loading-screen" data-testid="account-error">
        <p role="status">{error ? "We couldn't load your account." : "Loading your meantime…"}</p>
        {error && (
          <button type="button" className="button" onClick={() => void refresh()}>
            Try again
          </button>
        )}
      </div>
    );
  }
  return <>{children}</>;
}
