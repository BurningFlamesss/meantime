import { useState, type FormEvent } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { ApiError, apiAsAdmin } from "../../lib/api";
import { apiErrorCode } from "./TwoFactor";

type ResetKind = "user" | "advertiser" | "operator";

const KINDS: Array<[ResetKind, string]> = [
  ["user", "Member"],
  ["advertiser", "Advertiser"],
  ["operator", "Operator key"],
];

const PLACEHOLDER: Record<ResetKind, string> = {
  user: "Sign-in email or member id",
  advertiser: "Sign-in email or advertiser id",
  operator: "Key id (10 hex characters)",
};

function resetMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const code = apiErrorCode(error);
    if (code === "no_factor") return "No authenticator on that account. Check the email or id.";
    if (code === "cannot_reset_own_factor") return "You cannot reset your own key. Ask another admin.";
    if (code === "email_ambiguous") return "Two accounts match that email in different case. Use the id.";
    if (code === "admin_role_required") return "Only an admin key can reset an authenticator.";
    if (error.status === 429) return "Too many requests. Wait a minute and try again.";
    if (error.status === 400) return "Fill in the account and try again.";
  }
  return "Could not reach the API.";
}

/**
 * Remove an authenticator so its owner can enrol again: a member or
 * advertiser who lost their phone and their recovery codes, or a colleague's
 * operator key. Admin only; the API audit-logs it, ends an operator key's
 * sessions and emails the member. Confirm who is asking before using it:
 * this turns two-step sign-in off for that account.
 */
export function AdminMfaReset() {
  const [kind, setKind] = useState<ResetKind>("user");
  const [subject, setSubject] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const id = subject.trim();
    if (!id || busy) return;
    const label = KINDS.find(([value]) => value === kind)?.[1].toLowerCase() ?? kind;
    if (!window.confirm(`Turn off two-step sign-in for the ${label} ${id}?`)) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await apiAsAdmin<{ ok: true }>("/admin/mfa/reset", {
        method: "POST",
        json: { kind, id, ...(notes.trim() ? { notes: notes.trim() } : {}) },
      });
      setDone(
        kind === "operator"
          ? "Reset. That key's sessions ended; its next sign-in enrols a new authenticator."
          : "Reset. The account signs in with its password alone and was emailed about it.",
      );
      setSubject("");
      setNotes("");
    } catch (err) {
      setError(resetMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="admin-mfa-reset" data-testid="admin-mfa-reset">
      <summary>
        <KeyRound size={14} />
        Authenticator reset
      </summary>
      <p>
        For someone who lost both their authenticator and their recovery codes. Confirm it is really
        them first: this turns two-step sign-in off for the account. Audited.
      </p>
      <form className="admin-mfa-reset-form" onSubmit={(event) => void submit(event)}>
        <div className="segmented-switch" role="radiogroup" aria-label="Account type">
          {KINDS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              className={kind === value ? "selected" : ""}
              onClick={() => setKind(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="admin-field">
          <span>Account</span>
          <input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder={PLACEHOLDER[kind]}
            autoComplete="off"
            spellCheck={false}
            maxLength={254}
          />
        </label>
        <label className="admin-field">
          <span>Note</span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="How you confirmed who asked (audited)"
            maxLength={500}
          />
        </label>
        <button className="button secondary" type="submit" disabled={busy || !subject.trim()}>
          {busy ? <Loader2 size={14} className="spin" /> : null}
          Reset authenticator
        </button>
      </form>
      {error ? (
        <p className="admin-error" role="alert">
          {error}
        </p>
      ) : null}
      {done ? <p className="admin-mfa-reset-done">{done}</p> : null}
    </details>
  );
}
