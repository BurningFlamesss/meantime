import { useState, type FormEvent } from "react";
import { ArrowLeft, KeyRound, ShieldCheck } from "lucide-react";
import { ApiError, apiWithOperatorKey } from "../../lib/api";
import {
  OPERATOR_SESSION_TTL_MS,
  startOperatorSession,
  type OperatorSessionGrant,
} from "../../lib/operator-session";
import {
  CodeField,
  EnrollmentKey,
  RecoveryCodes,
  apiErrorCode,
  mfaMessage,
  normalizeCode,
  type MfaEnrollment,
} from "./TwoFactor";

const SESSION_HOURS = OPERATOR_SESSION_TTL_MS / 3_600_000;

interface MfaStatusResponse {
  role: "admin" | "review";
  keyId: string;
  enrolled: boolean;
}

type Step =
  | { kind: "key" }
  | { kind: "code" }
  | { kind: "enroll"; enrollment: MfaEnrollment }
  | { kind: "recovery"; codes: string[]; grant: OperatorSessionGrant };

function signInMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const code = apiErrorCode(error);
    if (code === "invalid_admin_key") return "That is not an operator key.";
    if (code === "admin_disabled" || error.status === 503) {
      return "Set ADMIN_API_KEY or REVIEW_API_KEY on the API to enable the console.";
    }
    if (code === "mfa_enrollment_required")
      return "This key has no authenticator yet. Start again to set one up.";
    if (code === "mfa_required") return "Enter the code from your authenticator app.";
  }
  return mfaMessage(error);
}

/**
 * Operator sign-in: the key, then an authenticator code. A key without an
 * authenticator enrols one first (trust on first use; the API audit-logs it
 * and emails OPS_ALERT_EMAIL). The key stays in component state for these
 * steps only; the console keeps just the session token the API returns.
 */
export function OperatorSignIn({ notice }: { notice?: string | null }) {
  const [step, setStep] = useState<Step>({ kind: "key" });
  const [key, setKey] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const restart = () => {
    setStep({ kind: "key" });
    setKey("");
    setCode("");
    setError(null);
  };

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(signInMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitKey = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = key.trim();
    if (!trimmed) return;
    void run(async () => {
      const status = await apiWithOperatorKey<MfaStatusResponse>("/admin/mfa/status", trimmed);
      setKey(trimmed);
      setCode("");
      if (status.enrolled) {
        setStep({ kind: "code" });
        return;
      }
      const enrollment = await apiWithOperatorKey<MfaEnrollment>("/admin/mfa/enroll", trimmed);
      setStep({ kind: "enroll", enrollment });
    });
  };

  const submitCode = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const grant = await apiWithOperatorKey<OperatorSessionGrant & { recoveryCodesLeft: number }>(
        "/admin/session",
        key,
        { code: normalizeCode(code) },
      );
      setKey("");
      setCode("");
      startOperatorSession(grant);
    });
  };

  const confirmEnrollment = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const res = await apiWithOperatorKey<OperatorSessionGrant & { recoveryCodes: string[] }>(
        "/admin/mfa/confirm",
        key,
        { code: normalizeCode(code) },
      );
      setKey("");
      setCode("");
      // The session starts only after the codes are acknowledged: starting it
      // now would swap this screen for the deck before they are saved.
      const { recoveryCodes, ...grant } = res;
      setStep({ kind: "recovery", codes: recoveryCodes, grant });
    });
  };

  const shown = error ?? notice ?? null;
  const errorBlock = shown ? (
    <div className="admin-error" role="alert">
      {shown}
    </div>
  ) : null;

  const back = (
    <button type="button" className="button text-button auth-mfa-back" onClick={restart}>
      <ArrowLeft size={14} /> Use a different key
    </button>
  );

  return (
    <section className="admin-live admin-live-connect" data-testid="admin-live-connect">
      <div className="admin-live-heading">
        <div>
          <span className="eyebrow">LIVE OPERATOR QUEUE</span>
          <h2>
            {step.kind === "key" && "Sign in to review real submissions."}
            {step.kind === "code" && "Enter your authenticator code."}
            {step.kind === "enroll" && "Set up an authenticator for this key."}
            {step.kind === "recovery" && "Save your recovery codes."}
          </h2>
          {step.kind === "key" && (
            <>
              <p>
                Laya only advises. Crediting funds, approving payouts, campaigns, tasks, insights
                and merch claims is a human decision and is audit-logged. A reviewer key sees
                content moderation only; money needs an admin key.
              </p>
              <p className="admin-live-session-note">
                Sign-in takes the key and a code from an authenticator app. The console keeps only a
                session token, for {SESSION_HOURS} hours or until you lock it; the key is not
                stored.
              </p>
            </>
          )}
          {step.kind === "enroll" && (
            <p>
              This key has no authenticator yet. Whoever sets one up now is the only person who can
              open the console with it, and the team is emailed. If you did not expect this screen,
              stop and tell an admin.
            </p>
          )}
        </div>
        <KeyRound size={20} />
      </div>

      {step.kind === "key" && (
        <form onSubmit={submitKey}>
          <div className="admin-live-connect-row">
            <label className="admin-field">
              <span>Operator key</span>
              <input
                type="password"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="ADMIN_API_KEY or REVIEW_API_KEY"
                autoComplete="off"
                data-testid="admin-live-key"
              />
            </label>
            <button
              className="button primary"
              type="submit"
              disabled={busy || !key.trim()}
              data-testid="admin-live-connect-button"
            >
              <ShieldCheck size={15} />
              {busy ? "Checking…" : "Continue"}
            </button>
          </div>
          {errorBlock}
        </form>
      )}

      {step.kind === "code" && (
        <form
          className="mfa-form auth-mfa-step"
          onSubmit={submitCode}
          data-testid="admin-live-code-step"
        >
          <CodeField
            id="admin-live-code"
            value={code}
            onChange={setCode}
            autoFocus
            invalid={Boolean(error)}
            hint="Lost the authenticator? A recovery code works here once."
            testId="admin-live-code"
          />
          {errorBlock}
          <div className="mfa-actions">
            <button
              type="submit"
              className="button primary"
              disabled={busy || code.trim().length < 6}
              data-testid="admin-live-code-button"
            >
              {busy ? "Checking…" : "Open live queue"}
            </button>
            {back}
          </div>
        </form>
      )}

      {step.kind === "enroll" && (
        <form
          className="mfa-form"
          onSubmit={confirmEnrollment}
          data-testid="admin-live-enroll-step"
        >
          <EnrollmentKey enrollment={step.enrollment} testId="admin-live-enroll" />
          <CodeField
            id="admin-live-enroll-code"
            value={code}
            onChange={setCode}
            invalid={Boolean(error)}
            testId="admin-live-enroll-code"
          />
          {errorBlock}
          <div className="mfa-actions">
            <button
              type="submit"
              className="button primary"
              disabled={busy || code.trim().length < 6}
              data-testid="admin-live-enroll-button"
            >
              {busy ? "Checking…" : "Confirm authenticator"}
            </button>
            {back}
          </div>
        </form>
      )}

      {step.kind === "recovery" && (
        <RecoveryCodes
          codes={step.codes}
          filename={`meantime-operator-${step.grant.keyId}-recovery-codes.txt`}
          doneLabel="Open live queue"
          onDone={() => startOperatorSession(step.grant)}
          testId="admin-live-recovery"
        />
      )}
    </section>
  );
}
