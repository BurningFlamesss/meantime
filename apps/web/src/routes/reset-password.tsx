import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, LoaderCircle } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { Logo } from "../experience/components/Brand";
import { MIN_PASSWORD_LENGTH, PasswordField } from "../lib/auth-form";

export interface ResetPasswordSearch {
  token?: string;
}

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [{ title: "Choose a new password | MeanTime" }] }),
  validateSearch: (search: Record<string, unknown>): ResetPasswordSearch => ({
    token: typeof search.token === "string" ? search.token : undefined,
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token } = Route.useSearch();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<"expired" | "mismatch" | "network" | "rate" | null>(null);
  const mismatch = confirm.length > 0 && confirm !== password;

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!token) return;
    setError(null);
    if (password !== confirm) {
      setError("mismatch");
      return;
    }
    setBusy(true);
    try {
      await api<{ ok: boolean; message: string }>("/auth/reset-password", {
        method: "POST",
        json: { token, password },
      });
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 400
          ? "expired"
          : err instanceof ApiError && err.status === 429
            ? "rate"
            : "network",
      );
    } finally {
      setBusy(false);
    }
  }

  const expired = !token || error === "expired";

  return (
    <div className="auth-screen">
      <div className="auth-shell auth-shell-solo">
        <section className="auth-card" aria-labelledby="reset-title">
          <div className="auth-brand">
            <Logo />
          </div>
          {done ? (
            <div className="auth-done" role="status">
              <CheckCircle2 size={26} color="#34d399" aria-hidden="true" />
              <h1 id="reset-title">Password updated</h1>
              <p>
                Your old sessions can no longer be renewed. Sign in with your new password to
                pick up where you left off.
              </p>
              <Link to="/sign-in" className="button primary">
                Sign in
              </Link>
            </div>
          ) : expired ? (
            <div className="auth-done">
              <h1 id="reset-title">This link no longer works</h1>
              <p role="alert">
                {token
                  ? "Reset links work once and expire after 30 minutes. Ask for a fresh one."
                  : "The reset link is missing its token. Open the link from your email again, or ask for a new one."}
              </p>
              <Link to="/forgot-password" className="button primary">
                Send a new link
              </Link>
            </div>
          ) : (
            <>
              <h1 id="reset-title">Choose a new password</h1>
              <p className="auth-lede">
                Saving it signs you out on every device, including the browser extension.
              </p>
              <form onSubmit={submit} className="auth-fields" aria-busy={busy}>
                <PasswordField
                  id="reset-password"
                  label="New password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  describedBy="reset-hint"
                />
                <p id="reset-hint" className="auth-hint">
                  At least {MIN_PASSWORD_LENGTH} characters.
                </p>
                <PasswordField
                  id="reset-password-confirm"
                  label="Confirm new password"
                  value={confirm}
                  onChange={setConfirm}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LENGTH}
                  describedBy={mismatch ? "reset-mismatch" : undefined}
                  invalid={mismatch}
                />
                {mismatch && (
                  <p id="reset-mismatch" className="auth-hint auth-hint-warn">
                    The passwords do not match yet.
                  </p>
                )}
                {error && (
                  <p role="alert" className="auth-error">
                    {error === "mismatch"
                      ? "The two passwords do not match."
                      : error === "rate"
                        ? "Too many attempts from this network. Wait a few minutes, then try again."
                        : "Could not reach the server. Try again."}
                  </p>
                )}
                <button type="submit" disabled={busy} className="button primary auth-submit">
                  {busy && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
                  {busy ? "Saving…" : "Save new password"}
                </button>
              </form>
            </>
          )}
          {!done && (
            <p className="auth-switch">
              <Link to="/sign-in" className="auth-link">
                Back to sign in
              </Link>
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
