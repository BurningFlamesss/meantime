import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { ArrowLeft, Check, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { ApiError, api, setToken } from "./api";
import { useStore } from "../experience/store";
import { Logo } from "../experience/components/Brand";
import { AdBox, type Creative } from "../experience/components/AdBox";
import { LOGIN, REGISTER } from "../experience/testIds/auth";
// TwoFactor imports PasswordField from here; the cycle is only between
// function declarations used at render time, so either side may load first.
import { CodeField, mfaMessage, normalizeCode } from "../experience/components/TwoFactor";

interface AuthResponse {
  accessToken: string;
}

/** `/auth/login` with two-step sign-in on: the password was right, a code is next. */
interface MfaChallenge {
  mfaRequired: true;
  mfaToken: string;
}

function needsCode(res: AuthResponse | MfaChallenge): res is MfaChallenge {
  return "mfaRequired" in res && res.mfaRequired === true;
}

export const MIN_PASSWORD_LENGTH = 10;

/**
 * A password input with a show/hide toggle. The toggle is a real button with
 * a state-describing label, so screen readers hear "Show password" /
 * "Hide password" rather than an icon.
 */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  minLength,
  describedBy,
  invalid,
  testId,
  trailing,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "new-password" | "current-password";
  minLength?: number;
  describedBy?: string;
  invalid?: boolean;
  testId?: string;
  trailing?: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const toggleLabel = visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`;
  return (
    <div className="auth-field">
      <div className="auth-label-row">
        <label className="auth-label" htmlFor={id}>
          {label}
        </label>
        {trailing}
      </div>
      <div className="auth-password">
        <input
          id={id}
          className="auth-input"
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          minLength={minLength}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          data-testid={testId}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="auth-reveal"
          aria-label={toggleLabel}
          aria-pressed={visible}
          aria-controls={id}
          title={toggleLabel}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

const SCENE_AD: Creative = {
  headline: "Fieldnote, notes that file themselves",
  description: "Drop in a thought; it lands in the right project.",
  cta: "Try it",
  url: "https://fieldnote.example",
};

/**
 * The right-hand panel: the one moment the product is about, drawn small. A
 * prompt goes out, the pill fills for its five seconds, then the same view
 * notice the chat demos use appears (a system event, not an earnings receipt).
 * The pill is the real AdBox, so it matches the extension and every other
 * preview. Decorative only (aria-hidden, inert); the sentence under it
 * carries the information for everyone.
 */
function AuthAside() {
  return (
    <aside className="auth-aside" aria-labelledby="auth-aside-title">
      <div className="auth-scene" aria-hidden="true" inert>
        <div className="auth-scene-prompt">Compare three laptops under $900</div>
        <div className="auth-scene-thinking">
          <i />
          <i />
          <i />
        </div>
        <div className="auth-scene-pill">
          <AdBox id="auth-scene-ad" creative={SCENE_AD} progress={0} />
        </div>
        <div className="chat-toast tone-ok auth-scene-toast">
          <span className="chat-toast-icon">
            <Check size={13} />
          </span>
          <span className="chat-toast-text">
            <strong>Ad view complete</strong>
            <small>5s in view · counts as one view</small>
          </span>
        </div>
      </div>
      <h2 id="auth-aside-title">Get paid for the wait.</h2>
      <p>
        While an AI thinks, a short text ad sits in the gap. Five seconds on screen is a verified
        view, and 55% of what the advertiser pays is yours. Ads are always labelled, and your
        prompts are never read.
      </p>
    </aside>
  );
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
  const { refresh, state } = useStore();
  const registering = mode === "sign-up";

  // A member who is already signed in has nothing to do here. Wait for the
  // account to load rather than trusting a stored token: a stale one is
  // cleared by the store and the form stays.
  useEffect(() => {
    if (state) void navigate({ to: "/dashboard", replace: true });
  }, [state, navigate]);
  const ids = useId();
  const hintId = `${ids}-hint`;
  const errorId = `${ids}-error`;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the password was right and the account has two-step sign-in on.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const mismatch = registering && confirm.length > 0 && confirm !== password;

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    if (registering && password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await api<AuthResponse | MfaChallenge>(
        registering ? "/auth/register" : "/auth/login",
        {
          method: "POST",
          json: {
            email: email.trim().toLowerCase(),
            password,
            ...(registering && referralCode ? { referralCode } : {}),
          },
        },
      );
      if (needsCode(res)) {
        setMfaToken(res.mfaToken);
        setCode("");
        return;
      }
      await finish(res);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(
          err.status === 409
            ? "An account with that email already exists. Sign in instead."
            : err.status === 401
              ? "Email or password is incorrect."
              : err.status === 429
                ? "Too many attempts from this network. Wait a few minutes, then try again."
                : err.status === 400
                  ? `Check your email, and use a password of at least ${MIN_PASSWORD_LENGTH} characters.`
                  : "Could not reach the server. Try again.",
        );
      } else {
        setError("Could not reach the server. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function finish(res: AuthResponse): Promise<void> {
    setToken(res.accessToken);
    // The store mounted while signed out, so it still holds `signedIn:
    // false`. Refresh before navigating or `Protected` bounces straight
    // back to /sign-in and the form appears to do nothing.
    await refresh();
    await navigate({ to: "/dashboard" });
  }

  async function submitCode(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setBusy(true);
    try {
      const res = await api<AuthResponse>("/auth/mfa/verify", {
        method: "POST",
        json: { mfaToken, code: normalizeCode(code) },
      });
      await finish(res);
    } catch (err) {
      setError(mfaMessage(err));
      // An expired challenge needs the password again.
      if (err instanceof ApiError && err.body.includes("mfa_challenge_expired"))
        backToPassword(false);
    } finally {
      setBusy(false);
    }
  }

  function backToPassword(clearError = true): void {
    setMfaToken(null);
    setCode("");
    setPassword("");
    if (clearError) setError(null);
  }

  const describe = (...parts: Array<string | false>) =>
    parts.filter(Boolean).join(" ") || undefined;

  return (
    <div className="auth-screen">
      <div className="auth-shell">
        <section className="auth-card" aria-labelledby="auth-title">
          {/* Logo renders its own link to "/"; wrapping it in another Link nests
              anchors, which the HTML parser splits and breaks hydration. */}
          <div className="auth-brand">
            <Logo />
          </div>
          <h1 id="auth-title">
            {mfaToken ? "Two-step sign-in" : registering ? "Create your account" : "Welcome back"}
          </h1>
          <p className="auth-lede">
            {mfaToken
              ? "Enter the 6-digit code from your authenticator app."
              : registering
                ? "One account for the extension, your balance and payouts."
                : "Sign in to see your balance, views and payouts."}
          </p>
          {mfaToken ? (
            <form
              onSubmit={submitCode}
              className="auth-fields auth-mfa-step"
              aria-busy={busy}
              data-testid={LOGIN.mfaStep}
            >
              <CodeField
                id="auth-mfa-code"
                value={code}
                onChange={setCode}
                autoFocus
                invalid={!!error}
                hint="Lost your phone? A recovery code works here once."
                testId={LOGIN.mfaCodeInput}
              />
              {error && (
                <p id={errorId} role="alert" className="auth-error">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy || code.trim().length < 6}
                className="button primary auth-submit"
                data-testid={LOGIN.mfaSubmitButton}
              >
                {busy && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
                {busy ? "Checking…" : "Verify and sign in"}
              </button>
              <button
                type="button"
                className="button text-button auth-mfa-back"
                onClick={() => backToPassword()}
              >
                <ArrowLeft size={14} aria-hidden="true" /> Back to password
              </button>
            </form>
          ) : (
            <form onSubmit={submit} className="auth-fields" aria-busy={busy}>
              <div className="auth-field">
                <label className="auth-label" htmlFor="auth-email">
                  Email
                </label>
                <input
                  id="auth-email"
                  className="auth-input"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  spellCheck={false}
                  required
                  value={email}
                  aria-describedby={describe(!!error && errorId)}
                  aria-invalid={error && !mismatch ? true : undefined}
                  data-testid={registering ? REGISTER.emailInput : LOGIN.emailInput}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <PasswordField
                id="auth-password"
                label="Password"
                value={password}
                onChange={setPassword}
                autoComplete={registering ? "new-password" : "current-password"}
                minLength={registering ? MIN_PASSWORD_LENGTH : 1}
                describedBy={describe(registering && hintId, !!error && errorId)}
                invalid={!!error && !mismatch}
                testId={registering ? REGISTER.passwordInput : LOGIN.passwordInput}
                trailing={
                  registering ? undefined : (
                    <Link
                      to="/forgot-password"
                      className="auth-link auth-forgot"
                      data-testid={LOGIN.forgotPasswordLink}
                      title="Get a link to choose a new password"
                    >
                      Forgot password?
                    </Link>
                  )
                }
              />
              {registering && (
                <>
                  <p id={hintId} className="auth-hint">
                    At least {MIN_PASSWORD_LENGTH} characters. A short phrase is easier to remember.
                  </p>
                  <PasswordField
                    id="auth-password-confirm"
                    label="Confirm password"
                    value={confirm}
                    onChange={setConfirm}
                    autoComplete="new-password"
                    minLength={MIN_PASSWORD_LENGTH}
                    describedBy={describe(mismatch && `${ids}-mismatch`)}
                    invalid={mismatch}
                    testId={REGISTER.passwordConfirmInput}
                  />
                  {mismatch && (
                    <p id={`${ids}-mismatch`} className="auth-hint auth-hint-warn">
                      The passwords do not match yet.
                    </p>
                  )}
                </>
              )}
              {registering && referralCode && (
                <p className="auth-referral">
                  Referral code <span className="mono">{referralCode}</span> is applied: $0.50 on
                  top of the $0.50 welcome bonus, both paid once you earn $5.00 from verified views.
                </p>
              )}
              {error && (
                <p id={errorId} role="alert" className="auth-error">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="button primary auth-submit"
                data-testid={registering ? REGISTER.submitButton : LOGIN.submitButton}
              >
                {busy && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
                {busy
                  ? registering
                    ? "Creating account…"
                    : "Signing in…"
                  : registering
                    ? "Create account"
                    : "Sign in"}
              </button>
            </form>
          )}
          <p className="auth-switch">
            {registering ? (
              <>
                Already have an account?{" "}
                <Link to="/sign-in" className="auth-link" data-testid={REGISTER.loginLink}>
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New here?{" "}
                <Link to="/sign-up" className="auth-link" data-testid={LOGIN.registerLink}>
                  Create an account
                </Link>
              </>
            )}
          </p>
          {registering && (
            <p className="auth-legal">
              By creating an account you agree to the{" "}
              <Link to="/terms" className="auth-link">
                terms
              </Link>{" "}
              and the{" "}
              <Link to="/privacy" className="auth-link">
                privacy policy
              </Link>
              .
            </p>
          )}
        </section>
        <AuthAside />
      </div>
    </div>
  );
}
