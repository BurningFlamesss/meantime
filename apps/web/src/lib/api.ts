import { IS_DEV_MODE } from "./mode";
import { endOperatorSession, getOperatorToken } from "./operator-session";

const envApiBase = (import.meta as { env?: { VITE_API_BASE?: string } }).env?.VITE_API_BASE;

/**
 * `VITE_API_BASE` wins. Without it, production serves the API from the
 * `api.` subdomain of the web host (meantime.tech → api.meantime.tech; the
 * admin.meantime.tech console uses the same API), and development reaches the API on port 3001 of whichever host served the page.
 */
function resolveApiBase(): string {
  if (envApiBase) return envApiBase.replace(/\/+$/, "");
  if (typeof window === "undefined") return "http://localhost:3001";
  const { protocol, hostname } = window.location;
  const local = hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
  if (local) return "http://localhost:3001";
  if (!IS_DEV_MODE) return `${protocol}//api.${hostname.replace(/^(?:www|admin)\./, "")}`;
  return `${protocol}//${hostname}:3001`;
}

const API_BASE = resolveApiBase();

// Advertiser sessions use their own token so an advertiser sign-in never
// disturbs (or escalates) the signed-in viewer's user session.
const ADVERTISER_SESSION_KEY = "mt_advertiser_session";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("mt_token");
}

export function setToken(token: string): void {
  localStorage.setItem("mt_token", token);
}

export function clearToken(): void {
  if (typeof window !== "undefined") localStorage.removeItem("mt_token");
}

export interface AdvertiserSession {
  accessToken: string;
  /** Rotating refresh token; the access token lives one hour. */
  refreshToken: string;
}

function readAdvertiserSession(): AdvertiserSession | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(ADVERTISER_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AdvertiserSession>;
    if (!parsed.accessToken) return null;
    return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken ?? "" };
  } catch {
    return null;
  }
}

export function getAdvertiserToken(): string | null {
  return readAdvertiserSession()?.accessToken ?? null;
}

/** Fired when a portal session starts or ends, so the navbar can follow. */
export const ADVERTISER_SESSION_CHANGED_EVENT = "mt:advertiser-session-changed";

export function setAdvertiserSession(session: AdvertiserSession): void {
  const started = !readAdvertiserSession();
  localStorage.setItem(ADVERTISER_SESSION_KEY, JSON.stringify(session));
  // A token rotation is not a new session; only announce a sign-in.
  if (started) window.dispatchEvent(new Event(ADVERTISER_SESSION_CHANGED_EVENT));
}

export function clearAdvertiserSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ADVERTISER_SESSION_KEY);
  window.dispatchEvent(new Event(ADVERTISER_SESSION_CHANGED_EVENT));
}

/** Fired when the portal session is gone for good, so pages can show sign-in. */
export const ADVERTISER_SIGNED_OUT_EVENT = "mt:advertiser-signed-out";

// Refresh tokens are single-use. The portal loads campaigns, funds and
// insights in parallel; without a shared in-flight rotation, every request
// that hits an expired access token would present the same refresh token,
// all but the first would be refused, and the session would be cleared.
let rotation: Promise<AdvertiserSession | null> | null = null;

function rotateAdvertiserSession(): Promise<AdvertiserSession | null> {
  rotation ??= rotateAdvertiserSessionOnce().finally(() => {
    rotation = null;
  });
  return rotation;
}

/** Exchange the stored refresh token for a fresh one-token pair. */
async function rotateAdvertiserSessionOnce(): Promise<AdvertiserSession | null> {
  const current = readAdvertiserSession();
  if (!current?.refreshToken) return null;
  try {
    const res = await fetch(`${API_BASE}/advertiser/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<AdvertiserSession>;
    if (!data.accessToken || !data.refreshToken) return null;
    const next: AdvertiserSession = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    };
    setAdvertiserSession(next);
    return next;
  } catch {
    return null;
  }
}

/** Revoke the portal session server-side, then forget it locally. */
export async function revokeAdvertiserSession(): Promise<void> {
  const current = readAdvertiserSession();
  clearAdvertiserSession();
  if (!current?.refreshToken) return;
  try {
    await fetch(`${API_BASE}/advertiser/logout`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
  } catch {
    // Local sign-out already happened; a network blip must not block it.
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: string,
  ) {
    super(`${status}: ${body}`);
    this.name = "ApiError";
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, body });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new ApiError(res.status, text);
  }
  return (await res.json()) as T;
}

// The console keeps only a session token (operator-session.ts). The key is
// sent once, with a code, to open that session, and never stored.
export function hasOperatorSession(): boolean {
  return getOperatorToken() !== null;
}

/** End the session here and on the API, which revokes the token. */
export function endAdminSession(): void {
  const token = getOperatorToken();
  endOperatorSession("locked");
  if (!token) return;
  void fetch(`${API_BASE}/admin/session/end`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "x-admin-session": token },
    body: "{}",
  }).catch(() => undefined);
}

/**
 * The sign-in steps that need the key itself: `/admin/mfa/status`,
 * `/admin/mfa/enroll`, `/admin/mfa/confirm` and `/admin/session`. The key
 * goes in this one request and is not kept.
 */
export async function apiWithOperatorKey<T>(path: string, key: string, json: unknown = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "x-admin-key": key },
    body: JSON.stringify(json),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new ApiError(res.status, text);
  }
  return (await res.json()) as T;
}

/** Operator calls under the x-admin-session header. Never uses a user token. */
export async function apiAsAdmin<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const token = getOperatorToken();
  if (!token) throw new ApiError(401, "operator_session_required");
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  headers.set("x-admin-session", token);
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, body });
  if (!res.ok) {
    // 401 means the session was refused (expired, revoked, key removed). A
    // 403 is a reviewer on an admin-only route, which must not end it.
    if (res.status === 401) endOperatorSession("rejected");
    const text = await res.text().catch(() => res.statusText);
    throw new ApiError(res.status, text);
  }
  return (await res.json()) as T;
}

/** Portal calls under the advertiser token instead of the viewer token. */
export async function apiAsAdvertiser<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set("Content-Type", "application/json");
  }

  const send = (token: string | null): Promise<Response> => {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set("Authorization", `Bearer ${token}`);
    return fetch(`${API_BASE}${path}`, { ...init, headers: requestHeaders, body });
  };

  const sentToken = getAdvertiserToken();
  let res = await send(sentToken);
  // Access tokens are short-lived; one rotation attempt keeps a working portal
  // session alive without asking the advertiser to sign in again.
  if (res.status === 401) {
    // A parallel request may already have rotated the pair: reuse it.
    const stored = getAdvertiserToken();
    const next =
      stored && stored !== sentToken
        ? readAdvertiserSession()
        : await rotateAdvertiserSession();
    if (next) res = await send(next.accessToken);
    if (!next || res.status === 401) {
      clearAdvertiserSession();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(ADVERTISER_SIGNED_OUT_EVENT));
      }
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new ApiError(res.status, text);
  }
  return (await res.json()) as T;
}
