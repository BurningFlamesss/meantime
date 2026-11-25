import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { ApiError, api, setToken } from "./api";
import { useStore } from "../experience/store";
import { Logo } from "../experience/components/Brand";

interface AuthResponse {
  accessToken: string;
}

/**
 * Shared email/password form for /sign-in and /sign-up. `referralCode` arrives
 * from a `/r/<code>` link and is only sent on registration; the server decides
 * whether the attribution is legitimate (self-referrals are dropped).
 */
export function AuthForm({
  mode,
  referralCode,
}: {
  mode: "sign-in" | "sign-up";
  referralCode?: string;
}) {
  const navigate = useNavigate();
  const { refresh } = useStore();
  const registering = mode === "sign-up";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api<AuthResponse>(registering ? "/auth/register" : "/auth/login", {
        method: "POST",
        json: {
          email: email.trim().toLowerCase(),
          password,
          ...(registering && referralCode ? { referralCode } : {}),
        },
      });
      setToken(res.accessToken);
      // The store mounted while signed out, so it still holds `signedIn:
      // false`. Refresh before navigating or `Protected` bounces straight
      // back to /sign-in and the form appears to do nothing.
      await refresh();
      await navigate({ to: "/dashboard" });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(
          err.status === 409
            ? "An account with that email already exists."
            : err.status === 401
              ? "Email or password is incorrect."
              : err.status === 429
                ? "Too many sign-in attempts from this IP. Please wait a few minutes before trying again."
                : err.status === 400
                  ? "Check your email and use a password of at least 10 characters."
                  : "Could not reach the server. Try again.",
        );
      } else {
        setError("Could not reach the server. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        {/* Logo renders its own link to "/"; wrapping it in another Link nests
            anchors, which the HTML parser splits and breaks hydration. */}
        <div className="auth-brand">
          <Logo />
        </div>
        <h1>{registering ? "Create your account" : "Welcome back"}</h1>
        <p>
          {registering
            ? "Start earning 55% of every verified ad view."
            : "Sign in to see your balance and payouts."}
        </p>
        <form onSubmit={submit} className="auth-fields">
          <div>
            <label className="auth-label" htmlFor="auth-email">
              Email
            </label>
            <input
              id="auth-email"
              className="auth-input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-label" htmlFor="auth-password">
              Password
            </label>
            <input
              id="auth-password"
              className="auth-input"
              type="password"
              autoComplete={registering ? "new-password" : "current-password"}
              required
              minLength={registering ? 10 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {registering && <p className="auth-hint">At least 10 characters.</p>}
            {registering && referralCode && (
              <p className="auth-referral">
                Referral code <span className="mono">{referralCode}</span> will be applied.
                The bonus vests only after you earn $1.00 in verified views.
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="auth-error">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className="button primary auth-submit">
            {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
            <ArrowUpRight size={14} />
          </button>
        </form>
        <p className="auth-switch">
          {registering ? (
            <>
              Already have an account?{" "}
              <Link to="/sign-in" className="auth-link">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New here?{" "}
              <Link to="/sign-up" className="auth-link">
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
