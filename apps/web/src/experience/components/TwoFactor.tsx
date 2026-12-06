import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Copy, Download, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { ApiError } from "../../lib/api";
import { CopyButton } from "./CopyButton";
import { PasswordField } from "../../lib/auth-form";

/**
 * Time-based two-step sign-in (TOTP, RFC 6238), shared by members, advertisers
 * and the operator console. The secret is shown once, as a QR code the API
 * renders and as text; recovery codes are shown once and stored only as
 * hashes on the API.
 */

export interface MfaEnrollment {
  secret: string;
  otpauthUri: string;
  /** A server-rendered SVG data URL: no third-party QR service sees the secret. */
  qrDataUrl: string;
}

export interface MfaStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  enabledAt: string | null;
}

/** The `{ error }` code of an API refusal, if the body carries one. */
export function apiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  try {
    const parsed: unknown = JSON.parse(error.body);
    if (
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof parsed.error === "string"
    ) {
      return parsed.error;
    }
  } catch {
    // Non-JSON body: the caller falls back to the status.
  }
  return null;
}

/** Copy for the refusals every 2FA step shares. */
export function mfaMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return "Could not reach the API. Try again.";
  const code = apiErrorCode(error);
  if (code === "invalid_mfa_code")
    return "That code did not match. Use the current code, or a recovery code.";
  if (code === "mfa_challenge_expired")
    return "The sign-in step timed out. Enter your password again.";
  if (code === "invalid_credentials") return "That password is not right.";
  if (code === "no_pending_enrollment") return "Setup expired. Start again.";
  if (code === "mfa_already_enrolled") return "Two-step sign-in is already on.";
  if (code === "mfa_not_enabled") return "Two-step sign-in is off.";
  if (code === "validation_failed") return "Enter the 6-digit code.";
  if (error.status === 429) return "Too many attempts. Wait a few minutes and try again.";
  return `Request failed (${error.status}).`;
}

/** Strip spaces so a code pasted as "123 456" works; recovery codes keep their dash. */
export function normalizeCode(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

export function CodeField({
  id,
  value,
  onChange,
  label = "Authentication code",
  hint,
  autoFocus = false,
  invalid = false,
  testId,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  hint?: string;
  autoFocus?: boolean;
  invalid?: boolean;
  testId?: string;
}) {
  return (
    <div className="auth-field">
      <label className="auth-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="auth-input mfa-code-input"
        // Recovery codes carry letters, so no numeric keypad.
        inputMode="text"
        autoComplete="one-time-code"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={32}
        placeholder="123456"
        required
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
      />
      {hint && <p className="mfa-hint">{hint}</p>}
    </div>
  );
}

/** The QR code and the same secret as text, for apps that cannot scan. */
export function EnrollmentKey({
  enrollment,
  testId,
}: {
  enrollment: MfaEnrollment;
  testId?: string;
}) {
  const grouped = enrollment.secret.replace(/(.{4})/g, "$1 ").trim();
  return (
    <div className="mfa-enroll" data-testid={testId}>
      <img
        className="mfa-qr"
        src={enrollment.qrDataUrl}
        width={176}
        height={176}
        alt="QR code for your authenticator app"
      />
      <div className="mfa-enroll-copy">
        <ol className="mfa-steps">
          <li>Open an authenticator app (any TOTP app works).</li>
          <li>Scan the code, or enter the key below by hand.</li>
          <li>Type the 6-digit code it shows.</li>
        </ol>
        <span className="eyebrow">SETUP KEY</span>
        <div className="mfa-secret">
          <code className="mono" data-testid={testId ? `${testId}-secret` : undefined}>
            {grouped}
          </code>
          <CopyButton value={enrollment.secret} label="setup key" />
        </div>
      </div>
    </div>
  );
}

/** Shown once. The API keeps only hashes, so a lost list cannot be shown again. */
export function RecoveryCodes({
  codes,
  filename,
  onDone,
  doneLabel = "I saved these codes",
  testId,
}: {
  codes: string[];
  filename: string;
  onDone: () => void;
  doneLabel?: string;
  testId?: string;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const text = codes.join("\n");

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied");
    } catch {
      setCopied("Select to copy");
    }
  };

  const download = () => {
    const blob = new Blob(
      [
        `MeanTime recovery codes\nEach code works once, in place of an authenticator code.\n\n${text}\n`,
      ],
      { type: "text/plain" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mfa-recovery" data-testid={testId}>
      <p className="mfa-lede">
        Each code signs you in once if you lose your authenticator. Keep them somewhere safe: they
        are not shown again.
      </p>
      <ul className="mfa-code-grid mono" data-testid={testId ? `${testId}-list` : undefined}>
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="mfa-actions">
        <button type="button" className="button secondary" onClick={() => void copyAll()}>
          <Copy size={14} /> {copied ?? "Copy"}
        </button>
        <button type="button" className="button secondary" onClick={download}>
          <Download size={14} /> Download
        </button>
      </div>
      <label className="mfa-check">
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => setSaved(event.target.checked)}
        />
        <span>I stored these codes somewhere other than this device.</span>
      </label>
      <button
        type="button"
        className="button primary"
        disabled={!saved}
        onClick={onDone}
        data-testid={testId ? `${testId}-done` : undefined}
      >
        {doneLabel}
      </button>
    </div>
  );
}

type Caller = <T>(path: string, init?: RequestInit & { json?: unknown }) => Promise<T>;

type Mode =
  | { kind: "idle" }
  | { kind: "enrolling"; enrollment: MfaEnrollment }
  | { kind: "codes"; codes: string[] }
  | { kind: "regenerate" }
  | { kind: "disable" };

/**
 * Settings panel for a member (`api`, `/me/mfa`) or an advertiser
 * (`apiAsAdvertiser`, `/advertiser/me/mfa`). Turning it off needs the password
 * and a code, so a stolen session alone cannot remove it.
 */
export function TwoFactorPanel({
  call,
  base,
  testId = "mfa-panel",
  onStatus,
  note,
}: {
  call: Caller;
  base: "/me/mfa" | "/advertiser/me/mfa";
  testId?: string;
  /** One quiet line under the description, e.g. which login this covers. */
  note?: string;
  /** Lets a page show the on/off state elsewhere (the profile's setup checks). */
  onStatus?: (status: MfaStatus) => void;
}) {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: "idle" });
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await call<MfaStatus>(base));
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? `Could not load (${err.status}).` : "Could not reach the API.",
      );
    }
  }, [call, base]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (status) onStatus?.(status);
  }, [status, onStatus]);

  const reset = (next: Mode = { kind: "idle" }) => {
    setMode(next);
    setCode("");
    setPassword("");
    setError(null);
  };

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(mfaMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const enrollment = await call<MfaEnrollment>(`${base}/enroll`, { method: "POST", json: {} });
      reset({ kind: "enrolling", enrollment });
    });

  const confirm = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const res = await call<{ recoveryCodes: string[] }>(`${base}/confirm`, {
        method: "POST",
        json: { code: normalizeCode(code) },
      });
      reset({ kind: "codes", codes: res.recoveryCodes });
      void load();
    });
  };

  const regenerate = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const res = await call<{ recoveryCodes: string[] }>(`${base}/recovery-codes`, {
        method: "POST",
        json: { code: normalizeCode(code) },
      });
      reset({ kind: "codes", codes: res.recoveryCodes });
      void load();
    });
  };

  const disable = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await call<{ ok: true }>(`${base}/disable`, {
        method: "POST",
        json: { password, code: normalizeCode(code) },
      });
      reset();
      await load();
    });
  };

  const enabledOn = status?.enabledAt ? new Date(status.enabledAt).toLocaleDateString() : null;

  return (
    <section className="panel mfa-panel" data-testid={testId}>
      <div className="mfa-panel-head">
        <div>
          <span className="eyebrow">TWO-STEP SIGN-IN</span>
          <h2>Authenticator app</h2>
          <p className="mfa-lede">
            After your password, sign-in asks for a 6-digit code from an app on your phone. Someone
            with your password alone cannot get in.
          </p>
          {note && <p className="mfa-hint">{note}</p>}
        </div>
        <span
          className={`mfa-state ${status?.enabled ? "on" : ""}`}
          data-testid={`${testId}-state`}
        >
          {status === null ? "—" : status.enabled ? "On" : "Off"}
        </span>
      </div>

      {loadError && (
        <p className="auth-error" role="alert">
          {loadError}
        </p>
      )}

      {status && mode.kind === "idle" && !status.enabled && (
        <button
          type="button"
          className="button primary"
          onClick={() => void start()}
          disabled={busy}
          data-testid={`${testId}-enable`}
        >
          <ShieldCheck size={15} /> {busy ? "Starting…" : "Turn on"}
        </button>
      )}

      {status && mode.kind === "idle" && status.enabled && (
        <>
          <dl className="mfa-facts">
            <div>
              <dt>On since</dt>
              <dd>{enabledOn ?? "—"}</dd>
            </div>
            <div>
              <dt>Recovery codes left</dt>
              <dd className="mono" data-testid={`${testId}-codes-left`}>
                {status.recoveryCodesLeft}
              </dd>
            </div>
          </dl>
          {status.recoveryCodesLeft <= 3 && (
            <p className="auth-hint-warn mfa-hint">Few recovery codes left. Make a new set.</p>
          )}
          <div className="mfa-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => reset({ kind: "regenerate" })}
              data-testid={`${testId}-regenerate`}
            >
              <KeyRound size={14} /> New recovery codes
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => reset({ kind: "disable" })}
              data-testid={`${testId}-disable`}
            >
              <ShieldOff size={14} /> Turn off
            </button>
          </div>
        </>
      )}

      {mode.kind === "enrolling" && (
        <form className="mfa-form mfa-form-enroll" onSubmit={confirm}>
          <EnrollmentKey enrollment={mode.enrollment} testId={`${testId}-enroll`} />
          {/* Grouped so a wide page can set the confirm step beside the key. */}
          <div className="mfa-confirm">
            <CodeField
              id={`${testId}-confirm-code`}
              value={code}
              onChange={setCode}
              autoFocus
              invalid={Boolean(error)}
              testId={`${testId}-confirm-code`}
            />
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            <div className="mfa-actions">
              <button
                type="submit"
                className="button primary"
                disabled={busy || code.trim().length < 6}
                data-testid={`${testId}-confirm`}
              >
                {busy ? "Checking…" : "Confirm and turn on"}
              </button>
              <button type="button" className="button secondary" onClick={() => reset()}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      {mode.kind === "codes" && (
        <RecoveryCodes
          codes={mode.codes}
          filename="meantime-recovery-codes.txt"
          onDone={() => reset()}
          testId={`${testId}-recovery`}
        />
      )}

      {mode.kind === "regenerate" && (
        <form className="mfa-form" onSubmit={regenerate}>
          <p className="mfa-lede">The old codes stop working as soon as the new ones are made.</p>
          <CodeField
            id={`${testId}-regen-code`}
            value={code}
            onChange={setCode}
            autoFocus
            invalid={Boolean(error)}
          />
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <div className="mfa-actions">
            <button
              type="submit"
              className="button primary"
              disabled={busy || code.trim().length < 6}
            >
              {busy ? "Checking…" : "Make new codes"}
            </button>
            <button type="button" className="button secondary" onClick={() => reset()}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode.kind === "disable" && (
        <form className="mfa-form" onSubmit={disable}>
          <p className="mfa-lede">Confirm with your password and a current code.</p>
          <PasswordField
            id={`${testId}-disable-password`}
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
          <CodeField
            id={`${testId}-disable-code`}
            value={code}
            onChange={setCode}
            invalid={Boolean(error)}
          />
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <div className="mfa-actions">
            <button
              type="submit"
              className="button danger"
              disabled={busy || !password || code.trim().length < 6}
              data-testid={`${testId}-disable-confirm`}
            >
              {busy ? "Checking…" : "Turn off two-step sign-in"}
            </button>
            <button type="button" className="button secondary" onClick={() => reset()}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
