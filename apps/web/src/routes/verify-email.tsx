import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowUpRight, CheckCircle2, MailX, LoaderCircle } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { Logo } from "../experience/components/Brand";

export interface VerifyEmailSearch {
  token?: string;
}

export const Route = createFileRoute("/verify-email")({
  head: () => ({ meta: [{ title: "Verify your email | MeanTime" }] }),
  validateSearch: (search: Record<string, unknown>): VerifyEmailSearch => ({
    token: typeof search.token === "string" ? search.token : undefined,
  }),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();

  const [state, setState] = useState<"verifying" | "success" | "error" | "idle">(
    token ? "verifying" : "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;

    async function verify() {
      try {
        await api<{ ok: boolean; message: string }>("/auth/verify-email", {
          method: "POST",
          json: { token },
        });
        if (active) setState("success");
      } catch (err) {
        if (!active) return;
        setState("error");
        if (err instanceof ApiError) {
          setErrorMessage(
            err.status === 400
              ? "This verification link is invalid or has already expired."
              : "Could not verify your email. Please try again.",
          );
        } else {
          setErrorMessage("Could not reach the server. Please try again.");
        }
      }
    }

    void verify();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleResend(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!email.trim()) return;
    setResending(true);
    setResendStatus(null);
    try {
      await api<{ ok: boolean; message: string }>("/auth/resend-verification", {
        method: "POST",
        json: { email: email.trim().toLowerCase() },
      });
      setResendStatus("A new verification link has been sent to your email address.");
    } catch {
      setResendStatus("Failed to send verification email. Please try again in a few minutes.");
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="verify-card">
      {/* Logo renders its own link to "/"; do not wrap it in another Link. */}
      <div className="auth-brand" style={{ justifyContent: "center", width: "100%" }}>
        <Logo />
      </div>

      {state === "verifying" && (
        <div className="verify-state">
          <LoaderCircle size={28} className="spin" />
          <h1>Verifying your email…</h1>
          <p>Please wait while we confirm your email address.</p>
        </div>
      )}

      {state === "success" && (
        <div className="verify-state">
          <CheckCircle2 size={28} />
          <h1>Email confirmed</h1>
          <p>
            Your email address has been successfully verified. You now have full
            access to your MeanTime account.
          </p>
          <button
            onClick={() => void navigate({ to: "/dashboard" })}
            className="button primary"
          >
            Continue to dashboard
            <ArrowUpRight size={14} />
          </button>
          <p className="verify-back">
            Or{" "}
            <Link to="/sign-in" className="auth-link">
              sign in
            </Link>
          </p>
        </div>
      )}

      {state === "error" && (
        <div className="verify-state">
          <MailX size={28} style={{ color: "#f87171" }} />
          <h1>Verification failed</h1>
          <p>{errorMessage || "The verification link is invalid or has expired."}</p>
          <form onSubmit={handleResend} className="verify-form">
            <label className="auth-label" htmlFor="resend-email">
              Request a new verification link
            </label>
            <input
              id="resend-email"
              type="email"
              className="auth-input"
              placeholder="Enter your email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {resendStatus && <p className="task-note" role="status">{resendStatus}</p>}
            <button type="submit" disabled={resending} className="button primary">
              {resending ? "Sending…" : "Resend verification email"}
            </button>
          </form>
        </div>
      )}

      {state === "idle" && (
        <div className="verify-state">
          <MailX size={28} style={{ color: "#f87171" }} />
          <h1>Verify your email</h1>
          <p>Enter your email address below and we'll send you a new verification link.</p>
          <form onSubmit={handleResend} className="verify-form">
            <label className="auth-label" htmlFor="idle-email">
              Email address
            </label>
            <input
              id="idle-email"
              type="email"
              className="auth-input"
              placeholder="name@example.com"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {resendStatus && <p className="task-note" role="status">{resendStatus}</p>}
            <button type="submit" disabled={resending} className="button primary">
              {resending ? "Sending…" : "Send verification link"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
