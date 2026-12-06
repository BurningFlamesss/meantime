import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { LoaderCircle, MailCheck } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { Logo } from "../experience/components/Brand";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({ meta: [{ title: "Reset your password | MeanTime" }] }),
  component: ForgotPasswordPage,
});

/**
 * Ask for a reset link. The API answers the same way whether or not the
 * address has an account, so this page never reveals which emails exist.
 */
function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const address = email.trim().toLowerCase();
    try {
      await api<{ ok: boolean; message: string }>("/auth/request-password-reset", {
        method: "POST",
        json: { email: address },
      });
      setSentTo(address);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? "Too many requests from this network. Wait a few minutes, then try again."
          : err instanceof ApiError && err.status === 400
            ? "Enter a valid email address."
            : "Could not reach the server. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-shell auth-shell-solo">
        <section className="auth-card" aria-labelledby="forgot-title">
          <div className="auth-brand">
            <Logo />
          </div>
          {sentTo ? (
            <div className="auth-done" role="status">
              <MailCheck size={26} color="#34d399" aria-hidden="true" />
              <h1 id="forgot-title">Check your inbox</h1>
              <p>
                If <span className="mono">{sentTo}</span> has a MeanTime account, a link to choose a
                new password is on its way. It works once and expires in 30 minutes.
              </p>
              <p>Nothing arrived after a few minutes? Check spam, or send another link.</p>
              <button type="button" className="button" onClick={() => setSentTo(null)}>
                Send another link
              </button>
            </div>
          ) : (
            <>
              <h1 id="forgot-title">Reset your password</h1>
              <p className="auth-lede">
                Enter the email you signed up with and we will send you a link to choose a new
                password.
              </p>
              <form onSubmit={submit} className="auth-fields" aria-busy={busy}>
                <div className="auth-field">
                  <label className="auth-label" htmlFor="forgot-email">
                    Email
                  </label>
                  <input
                    id="forgot-email"
                    className="auth-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    spellCheck={false}
                    required
                    value={email}
                    aria-describedby={error ? "forgot-error" : undefined}
                    aria-invalid={error ? true : undefined}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                {error && (
                  <p id="forgot-error" role="alert" className="auth-error">
                    {error}
                  </p>
                )}
                <button type="submit" disabled={busy} className="button primary auth-submit">
                  {busy && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
                  {busy ? "Sending link…" : "Send reset link"}
                </button>
              </form>
            </>
          )}
          <p className="auth-switch">
            Remembered it?{" "}
            <Link to="/sign-in" className="auth-link">
              Back to sign in
            </Link>
          </p>
        </section>
      </div>
    </div>
  );
}
