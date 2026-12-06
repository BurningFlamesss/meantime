import { useEffect, useState } from "react";

/**
 * The operator session on the admin host. An operator signs in with an
 * ADMIN_API_KEY or REVIEW_API_KEY plus an authenticator code; the API answers
 * with an 8-hour session token (`POST /admin/session`), and that token is all
 * the console keeps. The key itself is sent only during sign-in and never
 * stored, so a copied localStorage entry dies with the session, and the API
 * can revoke it (`POST /admin/session/end`).
 *
 * The token lives in localStorage on the admin origin only (admin.meantime.tech,
 * admin.localhost:3000), never on the member site, in a cookie or in a URL.
 * localStorage rather than sessionStorage so every console tab shares one
 * session and one expiry, and the main site's "Admin console" entry is true in
 * any tab. The expiry comes from the API, which enforces it too.
 */

/** One working shift; the API sets the real expiry, this is for display. */
export const OPERATOR_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const STORAGE_KEY = "mt_operator_session";
// Where an older console kept the key itself (sessionStorage). Dropped on sight.
const LEGACY_SESSION_KEY = "mt_admin_key";

/**
 * Non-secret flag that tells the main site an operator session is open, so its
 * workspace menu can offer the console. Its only value is the expiry time.
 */
export const OPERATOR_FLAG_COOKIE = "mt_operator_until";

/** Fired on this window whenever the session starts, ends or learns its role. */
export const OPERATOR_SESSION_EVENT = "meantime:operator-session";

export type OperatorRole = "admin" | "review";
export type OperatorEndReason = "locked" | "expired" | "rejected";

interface StoredSession {
  token: string;
  expiresAt: number;
  role: OperatorRole | null;
  keyId: string | null;
}

/** What `POST /admin/session` and `POST /admin/mfa/confirm` return. */
export interface OperatorSessionGrant {
  token: string;
  expiresAt: string;
  role: OperatorRole;
  keyId: string;
}

export interface OperatorSession {
  expiresAt: number;
  role: OperatorRole | null;
  keyId: string | null;
}

export interface OperatorSessionChange {
  ended: OperatorEndReason | null;
}

const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env ?? {};
const DEV_SERVER = env.DEV === true;

function parse(raw: string | null): StoredSession | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    // An entry from the key-storing console has `key` and no `token`: it
    // parses as nothing, so the key is never sent again and is removed below.
    const { token, expiresAt, role, keyId } = value as Record<string, unknown>;
    if (typeof token !== "string" || !token || typeof expiresAt !== "number") return null;
    return {
      token,
      expiresAt,
      role: role === "admin" || role === "review" ? role : null,
      keyId: typeof keyId === "string" ? keyId : null,
    };
  } catch {
    return null;
  }
}

function load(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const stored = parse(raw);
    if (raw && !stored) localStorage.removeItem(STORAGE_KEY);
    return stored;
  } catch {
    return null;
  }
}

function emit(ended: OperatorEndReason | null): void {
  window.dispatchEvent(new CustomEvent<OperatorSessionChange>(OPERATOR_SESSION_EVENT, { detail: { ended } }));
}

/* ---------------------------------------------------------------- flag */

/**
 * The cookie domain shared by the console and the site: the admin host minus
 * its `admin.` label (admin.meantime.tech → meantime.tech). Browsers refuse a
 * Domain of a bare single label such as `localhost`, so local hosts get none.
 */
function flagDomain(): string | null {
  const { hostname } = window.location;
  if (!hostname.startsWith("admin.")) return null;
  const parent = hostname.slice("admin.".length);
  if (!parent.includes(".")) return null;
  return parent;
}

function isLocalHost(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost");
}

// localhost and admin.localhost cannot share a cookie (see flagDomain), so the
// dev server keeps the flag for them instead (admin-host-dev.ts).
const DEV_FLAG_PATH = "/__operator-flag";

function writeFlag(expiresAt: number | null): void {
  const domain = flagDomain();
  const scope = `; Path=/; SameSite=Lax${domain ? `; Domain=${domain}` : ""}${
    window.location.protocol === "https:" ? "; Secure" : ""
  }`;
  const seconds = expiresAt === null ? 0 : Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  document.cookie =
    seconds > 0
      ? `${OPERATOR_FLAG_COOKIE}=${expiresAt}; Max-Age=${seconds}${scope}`
      : `${OPERATOR_FLAG_COOKIE}=; Max-Age=0${scope}`;
  if (DEV_SERVER && isLocalHost(window.location.hostname)) {
    void fetch(DEV_FLAG_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ until: seconds > 0 ? expiresAt : null }),
    }).catch(() => undefined);
  }
}

function cookieFlag(): number | null {
  for (const part of document.cookie.split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === OPERATOR_FLAG_COOKIE && value) {
      const until = Number(value);
      return Number.isFinite(until) && until > Date.now() ? until : null;
    }
  }
  return null;
}

async function readFlag(): Promise<number | null> {
  const fromCookie = cookieFlag();
  if (fromCookie !== null || !DEV_SERVER || !isLocalHost(window.location.hostname)) return fromCookie;
  try {
    const res = await fetch(DEV_FLAG_PATH, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const until = body && typeof body === "object" ? (body as { until?: unknown }).until : null;
    return typeof until === "number" && until > Date.now() ? until : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------- session */

/** The session token to send, or null when there is none or it has run out. */
export function getOperatorToken(): string | null {
  const stored = load();
  if (!stored) return null;
  if (stored.expiresAt <= Date.now()) {
    endOperatorSession("expired");
    return null;
  }
  return stored.token;
}

export function startOperatorSession(grant: OperatorSessionGrant): void {
  const parsed = Date.parse(grant.expiresAt);
  const session: StoredSession = {
    token: grant.token,
    expiresAt: Number.isFinite(parsed) ? parsed : Date.now() + OPERATOR_SESSION_TTL_MS,
    role: grant.role,
    keyId: grant.keyId,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  sessionStorage.removeItem(LEGACY_SESSION_KEY);
  writeFlag(session.expiresAt);
  emit(null);
}

export function endOperatorSession(reason: OperatorEndReason): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
  } catch {
    // Storage disabled: nothing was kept.
  }
  writeFlag(null);
  emit(reason);
}

/** Records the role the API reports for this session, for the console's nav. */
export function setOperatorRole(role: OperatorRole): void {
  const stored = load();
  if (!stored || stored.role === role) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...stored, role }));
  emit(null);
}

/**
 * Calls `listener` when the session changes in this tab or another one. A
 * session that is open in another tab and runs out here is ended once, by
 * whichever tab notices first.
 */
export function subscribeOperatorSession(listener: (change: OperatorSessionChange) => void): () => void {
  const local = (event: Event) => {
    const detail = (event as CustomEvent<OperatorSessionChange>).detail;
    listener(detail ?? { ended: null });
  };
  const other = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    listener({ ended: load() ? null : "locked" });
  };
  window.addEventListener(OPERATOR_SESSION_EVENT, local);
  window.addEventListener("storage", other);
  return () => {
    window.removeEventListener(OPERATOR_SESSION_EVENT, local);
    window.removeEventListener("storage", other);
  };
}

function snapshot(): OperatorSession | null {
  const stored = load();
  if (!stored || stored.expiresAt <= Date.now()) return null;
  return { expiresAt: stored.expiresAt, role: stored.role, keyId: stored.keyId };
}

/**
 * The open session on the admin host, or null. Read after mount (the server
 * render has no storage) and ended on time even if nothing else asks for the
 * token: a timer for the expiry, plus a check when the tab comes back, since a
 * sleeping laptop delays timers.
 */
export function useOperatorSession(): OperatorSession | null {
  const [session, setSession] = useState<OperatorSession | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      // getOperatorToken ends a session that has run out.
      getOperatorToken();
      const next = snapshot();
      setSession(next);
      if (timer !== undefined) clearTimeout(timer);
      timer = next ? setTimeout(sync, Math.max(0, next.expiresAt - Date.now()) + 50) : undefined;
      // Restore the site's flag if it was cleared (cookie wiped, dev server restarted).
      if (next) writeFlag(next.expiresAt);
    };
    sync();
    const unsubscribe = subscribeOperatorSession(() => {
      const next = snapshot();
      setSession(next);
      if (timer !== undefined) clearTimeout(timer);
      timer = next ? setTimeout(sync, Math.max(0, next.expiresAt - Date.now()) + 50) : undefined;
    });
    const wake = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", wake);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
  return session;
}

/**
 * On the main site: when the operator session open on the admin host ends,
 * or null if there is none. It only decides whether to offer the console; the
 * console still asks for the key and a code once its session is gone.
 */
export function useOperatorFlag(): number | null {
  const [until, setUntil] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      void readFlag().then((next) => {
        if (!live) return;
        setUntil(next);
        if (timer !== undefined) clearTimeout(timer);
        timer = next ? setTimeout(check, Math.max(0, next - Date.now()) + 50) : undefined;
      });
    };
    check();
    const wake = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", check);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
  return until;
}
