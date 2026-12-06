import { Link } from "@tanstack/react-router";
import { useCallback, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  Check,
  Landmark,
  LockKeyhole,
  MailCheck,
  Package,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  Upload,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { AD_LOGO } from "@meantime/shared/constants";
import { TwoFactorPanel, type MfaStatus } from "../components/TwoFactor";
import { DestinationSettings, PAYOUT_METHOD_LABEL } from "../components/DestinationSettings";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Protected } from "../Protected";
import { useStore } from "../store";
import { api, ApiError } from "../../lib/api";
import { encodeSquareImage } from "../../lib/square-image";

export function ProfilePage() {
  // The two-step panel owns its own data; it reports the state up so the header can count it.
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const onMfaStatus = useCallback((status: MfaStatus) => setMfa(status), []);
  return (
    <Protected>
      <div className="page-container profile-page">
        <ProfileHero mfa={mfa} />
        <div className="profile-columns">
          <PaymentSourcesPanel />
          <ShippingPanel />
        </div>
        <div id="two-step" className="profile-anchor">
          <TwoFactorPanel call={api} base="/me/mfa" testId="member-mfa" onStatus={onMfaStatus} />
        </div>
      </div>
    </Protected>
  );
}

function SectionHead({ eyebrow, title, lede }: { eyebrow: string; title: string; lede: string }) {
  return (
    <div className="mfa-panel-head">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        <p className="mfa-lede">{lede}</p>
      </div>
    </div>
  );
}

function ProfileHero({ mfa }: { mfa: MfaStatus | null }) {
  const { state, refresh } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  if (!state) return null;
  const p = state.profile;
  const editingName = nameDraft !== null;

  async function saveAvatar(avatar: string | null) {
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      await api("/me/profile", { method: "PATCH", json: { avatar } });
      await refresh();
    } catch {
      setPhotoError("Could not save your photo. Try again.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    setPhotoError(null);
    let encoded: string;
    try {
      encoded = await encodeSquareImage(file, "photo");
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "That image could not be read.");
      return;
    }
    await saveAvatar(encoded);
  }

  function cancelName() {
    setNameDraft(null);
    setNameError(null);
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    const trimmed = (nameDraft ?? "").trim();
    if (trimmed === (p.display_name ?? "")) {
      cancelName();
      return;
    }
    setNameBusy(true);
    setNameError(null);
    try {
      // An empty field clears the saved name; the email's local part shows instead.
      await api("/me/profile", { method: "PATCH", json: { displayName: trimmed || null } });
      await refresh();
      setNameDraft(null);
    } catch {
      setNameError("Could not save your name. Try again.");
    } finally {
      setNameBusy(false);
    }
  }

  async function resend() {
    setResendBusy(true);
    setResendNote(null);
    setResendError(null);
    try {
      await api("/auth/resend-verification", { method: "POST", json: {} });
      setResendNote("A new link is on its way. It expires in 24 hours.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && err.body.includes("already_verified")) {
        await refresh();
        return;
      }
      setResendError(
        err instanceof ApiError && err.status === 429
          ? "Too many requests. Wait a few minutes and try again."
          : "Could not send the link. Try again.",
      );
    } finally {
      setResendBusy(false);
    }
  }

  const memberSince = p.member_since
    ? new Date(p.member_since).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "—";

  const preferred = p.payout_method ?? "";
  const payoutsReady = Boolean(preferred && p.payout_destinations[preferred]);
  const checks: { key: string; label: string; done: boolean; status: string; href?: string }[] = [
    {
      key: "email",
      label: "Email address",
      done: p.email_verified,
      status: p.email_verified ? "Verified" : "Not verified",
    },
    {
      key: "payouts",
      label: "Payout source",
      done: payoutsReady,
      status: payoutsReady ? (PAYOUT_METHOD_LABEL[preferred] ?? preferred) : "Not set",
      href: "#payouts",
    },
    {
      key: "two-step",
      label: "Two-step sign-in",
      done: mfa?.enabled ?? false,
      status: mfa ? (mfa.enabled ? "On" : "Off") : "—",
      href: "#two-step",
    },
  ];
  const doneCount = checks.filter((c) => c.done).length;

  return (
    <section className="profile-hero" data-testid="profile-identity" aria-label="Your profile">
      <div className="profile-id">
        <div className="profile-photo-wrap">
          <span className="profile-photo" data-testid="profile-photo">
            {p.avatar ? (
              <img src={p.avatar} alt="Your profile photo" />
            ) : (
              <span aria-hidden="true">{p.initials}</span>
            )}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="profile-photo-edit"
                aria-label={p.avatar ? "Change or remove photo" : "Add a photo"}
                disabled={photoBusy}
                data-testid="profile-photo-menu"
              >
                <Camera size={14} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="profile-dropdown profile-photo-menu">
              <DropdownMenuLabel className="profile-photo-menu-hint">
                PNG, JPEG or WebP, cropped square to {AD_LOGO.SIZE_PX}px. SVG is not accepted.
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => fileRef.current?.click()}
                data-testid="profile-photo-upload"
              >
                <Upload size={14} aria-hidden="true" />
                {p.avatar ? "Upload a new photo" : "Upload a photo"}
              </DropdownMenuItem>
              {p.avatar && (
                <DropdownMenuItem
                  onSelect={() => void saveAvatar(null)}
                  data-testid="profile-photo-remove"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Remove photo
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept={AD_LOGO.TYPES.join(",")}
            data-testid="profile-photo-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void pickPhoto(file);
            }}
          />
        </div>

        <div className="profile-id-copy">
          {editingName ? (
            <form className="profile-name-form" onSubmit={saveName}>
              <label className="sr-only" htmlFor="profile-name">
                Display name
              </label>
              <input
                id="profile-name"
                className="auth-input"
                autoFocus
                maxLength={60}
                placeholder={p.email.split("@")[0] ?? ""}
                value={nameDraft ?? ""}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") cancelName();
                }}
                data-testid="profile-name-input"
              />
              <button type="submit" className="button primary small" disabled={nameBusy}>
                {nameBusy ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                className="button secondary small"
                disabled={nameBusy}
                onClick={cancelName}
              >
                Cancel
              </button>
              <p className="mfa-hint profile-name-hint">Leave it blank to use your email name.</p>
            </form>
          ) : (
            <div className="profile-name">
              <h1 data-testid="profile-name">{p.name}</h1>
              <button
                type="button"
                className="profile-icon-button"
                aria-label="Edit display name"
                onClick={() => setNameDraft(p.display_name ?? "")}
                data-testid="profile-name-edit"
              >
                <Pencil size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          {nameError && (
            <p className="auth-error" role="alert">
              {nameError}
            </p>
          )}

          <p className="profile-email-row">
            <span className="profile-email" data-testid="profile-email">
              {p.email}
            </span>
            <span
              className={`mfa-state ${p.email_verified ? "on" : "warn"}`}
              data-testid="profile-email-status"
            >
              {p.email_verified ? "Verified" : "Not verified"}
            </span>
          </p>
          {!p.email_verified && (
            <div className="profile-verify">
              <p className="mfa-hint">
                Confirm this address so payout and security emails reach you.
              </p>
              <button
                type="button"
                className="button secondary small"
                disabled={resendBusy}
                onClick={() => void resend()}
                data-testid="profile-resend-verification"
              >
                <MailCheck size={14} aria-hidden="true" />
                {resendBusy ? "Sending…" : "Send verification link"}
              </button>
              {resendNote && (
                <p className="task-note" role="status">
                  {resendNote}
                </p>
              )}
              {resendError && (
                <p className="auth-error" role="alert">
                  {resendError}
                </p>
              )}
            </div>
          )}

          <p className="profile-since">
            Member since <span data-testid="profile-member-since">{memberSince}</span>
          </p>
          {photoBusy && (
            <p className="mfa-hint" role="status">
              Saving your photo…
            </p>
          )}
          {photoError && (
            <p className="auth-error" role="alert">
              {photoError}
            </p>
          )}
        </div>
      </div>

      <div className="profile-checks" data-testid="profile-checks">
        <div className="profile-checks-head">
          <h2 id="profile-checks-title">Account checks</h2>
          <span className="mono" data-testid="profile-checks-count">
            {doneCount === checks.length ? "All done" : `${doneCount} of ${checks.length} done`}
          </span>
        </div>
        <div className="profile-checks-bar" aria-hidden="true">
          {checks.map((c) => (
            <i key={c.key} className={c.done ? "done" : undefined} />
          ))}
        </div>
        <ul aria-labelledby="profile-checks-title">
          {checks.map((c) => {
            const body = (
              <>
                <span className="profile-lamp" aria-hidden="true">
                  {c.done && <Check size={9} strokeWidth={3} />}
                </span>
                <span className="profile-check-label">{c.label}</span>
                <span className="profile-check-status">{c.status}</span>
              </>
            );
            return (
              <li
                key={c.key}
                className={c.done ? "done" : undefined}
                data-testid={`profile-check-${c.key}`}
              >
                {c.href ? <a href={c.href}>{body}</a> : <div>{body}</div>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

const PAYMENT_METHODS: readonly (readonly [string, LucideIcon])[] = [
  ["wise", Landmark],
  ["paypal", Wallet],
  ["esewa", Smartphone],
  ["khalti", Smartphone],
];

function PaymentSourcesPanel() {
  const { state, action } = useStore();
  const [editing, setEditing] = useState<string | null>(null);
  const [lastEdited, setLastEdited] = useState("wise");
  if (!state) return null;
  const p = state.profile;

  function edit(method: string) {
    setLastEdited(method);
    setEditing(method);
  }

  return (
    <section
      id="payouts"
      className="panel mfa-panel profile-anchor"
      data-testid="profile-payment-sources"
    >
      <SectionHead
        eyebrow="PAYOUTS"
        title="Where your money goes"
        lede="Payouts go to your preferred source. Each request is reviewed and sent by hand."
      />
      <ul className="profile-tiles">
        {/* Saved sources first, so the add rows sit together below them. */}
        {[...PAYMENT_METHODS]
          .sort(([a], [b]) => Number(!p.payout_destinations[a]) - Number(!p.payout_destinations[b]))
          .map(([method, Icon]) => {
            const title = PAYOUT_METHOD_LABEL[method] ?? method;
            const d = p.payout_destinations[method];
            const preferred = p.payout_method === method && Boolean(d);
            if (!d) {
              // Generic rails read as nouns; wallet brands keep their capitals.
              const noun = method === "wise" || method === "paypal" ? title.toLowerCase() : title;
              return (
                <li key={method} data-testid={`profile-source-${method}`}>
                  <button
                    type="button"
                    className="profile-tile empty"
                    aria-label={`Add ${noun}`}
                    onClick={() => edit(method)}
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span className="profile-tile-name">{title}</span>
                    <span className="profile-tile-add" aria-hidden="true">
                      <Plus size={14} />
                      Add
                    </span>
                  </button>
                </li>
              );
            }
            const detail =
              method === "wise"
                ? [d.bank, d.last4 && `•••• ${d.last4}`].filter(Boolean).join("  ")
                : (d.address ?? "");
            return (
              <li key={method} data-testid={`profile-source-${method}`}>
                <div className={`profile-tile${preferred ? " preferred" : ""}`}>
                  <span className="profile-tile-top">
                    <Icon size={16} aria-hidden="true" />
                    {title}
                    {preferred && (
                      <span className="mfa-state on">
                        <Check size={10} aria-hidden="true" /> Preferred
                      </span>
                    )}
                  </span>
                  <strong>{d.label || title}</strong>
                  <small className="mono">{detail || "Details saved"}</small>
                  <span className="profile-tile-actions">
                    <button type="button" className="text-button" onClick={() => edit(method)}>
                      Edit
                    </button>
                    {!preferred && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() =>
                          void action("/me/payouts/settings", { method }, "put").catch(() => {})
                        }
                      >
                        Make preferred
                      </button>
                    )}
                  </span>
                </div>
              </li>
            );
          })}
      </ul>
      <DestinationSettings
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        method={editing ?? lastEdited}
      />
    </section>
  );
}

const CLAIM_STATUS: Record<string, string> = {
  requested: "Awaiting review",
  approved: "Shipping",
  fulfilled: "Delivered",
  rejected: "Not approved",
  cancelled: "Cancelled",
};

function ShippingPanel() {
  const { state } = useStore();
  if (!state) return null;
  const names = new Map(state.rewards.milestones.map((m) => [m.id, m.name]));
  const shipments = Object.entries(state.profile.claims).filter(
    ([, c]) => c.hasShippingAddress || c.shippingCountry !== null,
  );

  return (
    <section
      id="shipments"
      className="panel mfa-panel profile-anchor"
      data-testid="profile-shipping"
    >
      <SectionHead
        eyebrow="SHIPMENTS"
        title="Reward parcels"
        lede="You give an address when you claim a physical reward. We keep it only for that parcel."
      />
      {shipments.length === 0 ? (
        <div className="profile-empty" data-testid="profile-shipping-empty">
          <Package size={18} aria-hidden="true" />
          <p>
            No parcels yet. Claim merch on the{" "}
            <Link to="/rewards" className="auth-link">
              reward path
            </Link>{" "}
            and its address shows here until it ships.
          </p>
        </div>
      ) : (
        <ul className="profile-list">
          {shipments.map(([id, c]) => (
            <li key={id} className="profile-row" data-testid={`profile-shipment-${id}`}>
              <Package size={18} aria-hidden="true" />
              <div className="profile-row-copy">
                <strong>{names.get(id) ?? "Reward"}</strong>
                <small>
                  {c.shippingCountry ? `Ships to ${c.shippingCountry}` : "Country not recorded"}
                  {c.hasShippingAddress ? ", address on file" : ", address deleted"}
                </small>
              </div>
              <span className={`mfa-state ${c.status === "fulfilled" ? "on" : ""}`}>
                {CLAIM_STATUS[c.status] ?? c.status}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="profile-privacy">
        <LockKeyhole size={13} aria-hidden="true" />
        Addresses are encrypted when they reach us. Only the person packing your parcel can open
        one, and it is deleted once the reward ships or the claim closes.
      </p>
    </section>
  );
}
