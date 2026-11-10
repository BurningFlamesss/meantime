import { Navigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useStore } from "./store";

export function Protected({ children }: { children: ReactNode }) {
  const { signedIn, loading } = useStore();
  if (loading) {
    return (
      <div className="loading-screen" data-testid="loading-screen">
        <span className="loading-mark" />
        <p>Loading your meantime…</p>
      </div>
    );
  }
  if (!signedIn) return <Navigate to="/sign-in" />;
  return <>{children}</>;
}
