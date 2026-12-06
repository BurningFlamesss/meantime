import type { Identity } from "./storage";
import { STORAGE_KEYS } from "./storage";
import { IS_DEV_MODE } from "./mode";

// WXT exposes `WXT_`-prefixed build env vars. Keep the cast local so the
// generated ImportMetaEnv type does not need a project-specific declaration.
const buildEnv = import.meta.env as unknown as Record<string, string | undefined>;

// A production build must never point a store install at localhost.
export const DEFAULT_API_BASE =
  buildEnv.WXT_API_BASE?.replace(/\/+$/, "") ??
  (IS_DEV_MODE ? "http://localhost:3001" : "https://api.meantime.tech");
export const WEB_BASE =
  buildEnv.WXT_WEB_BASE?.replace(/\/+$/, "") ??
  (IS_DEV_MODE ? "http://localhost:3000" : "https://meantime.tech");
const CONFIG_KEY = "api_config";

interface ApiConfig {
  baseUrl: string;
}

interface RefreshResponse {
  userId: string;
  deviceId: string | null;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: number;
}

// Only development builds take a server from the popup. A store build is
// pinned to its build-time API: its CSP allows no other host, and a field that
// sends the user's password wherever it points is a phishing lever.
export async function getApiBase(): Promise<string> {
  if (!IS_DEV_MODE) return DEFAULT_API_BASE;
  const stored = await chrome.storage.local.get(CONFIG_KEY);
  const saved = (stored[CONFIG_KEY] as ApiConfig | undefined)?.baseUrl;
  // A URL saved before the build changed (or before setApiBase checked it)
  // would be blocked by the CSP and read as "server down"; use the default.
  return saved && isGrantedApiUrl(saved) ? saved : DEFAULT_API_BASE;
}

/**
 * The API origins this build grants. The manifest's host_permissions and its
 * connect-src list the same origins (wxt.config.ts), and fetch to any other
 * origin is refused before a request is sent.
 */
export function grantedApiOrigins(): string[] {
  const manifest = chrome.runtime.getManifest();
  const hosts: string[] =
    "host_permissions" in manifest ? (manifest.host_permissions ?? []) : [];
  return hosts.map((pattern) => pattern.replace(/\/\*$/, ""));
}

function isGrantedApiUrl(url: string): boolean {
  try {
    return grantedApiOrigins().includes(new URL(url).origin);
  } catch {
    return false;
  }
}

export async function setApiBase(url: string): Promise<void> {
  if (!IS_DEV_MODE) return;
  const normalized = url.trim().replace(/\/+$/, "");
  if (!normalized) throw new Error("Server URL is required.");
  const parsed = new URL(normalized);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Server URL must start with http:// or https://.");
  }
  if (!isGrantedApiUrl(normalized)) {
    // 127.0.0.1 and localhost are different origins to the CSP.
    throw new Error(
      `This build can only reach ${grantedApiOrigins().join(" or ")}. ` +
        "Rebuild with WXT_API_BASE to use another server.",
    );
  }
  await chrome.storage.local.set({ [CONFIG_KEY]: { baseUrl: normalized } });
}

async function identity(): Promise<Identity | null> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.IDENTITY);
  return (stored[STORAGE_KEYS.IDENTITY] as Identity | undefined) ?? null;
}

async function storeIdentity(next: Identity): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.IDENTITY]: next });
}

type RefreshOutcome =
  | { kind: "ok"; identity: Identity }
  /** The server said this refresh token is no longer valid (401). */
  | { kind: "rejected" }
  /** Offline, rate limited or a server error: the session may still be fine. */
  | { kind: "unavailable" };

/**
 * Rotate the refresh token. The server revokes the presented session, so a
 * concurrent or replayed refresh fails rather than silently extending a
 * stolen token.
 */
async function rotateRefreshToken(base: string, current: Identity): Promise<RefreshOutcome> {
  try {
    const res = await fetch(`${base}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (res.status === 401) return { kind: "rejected" };
    if (!res.ok) return { kind: "unavailable" };
    const data = (await res.json()) as RefreshResponse;
    if (!data.accessToken || !data.refreshToken) return { kind: "unavailable" };
    const next: Identity = {
      userId: data.userId || current.userId,
      deviceId: data.deviceId ?? current.deviceId,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      tokenExpiresAt: data.refreshExpiresAt || current.tokenExpiresAt,
      email: current.email,
    };
    await storeIdentity(next);
    return { kind: "ok", identity: next };
  } catch {
    return { kind: "unavailable" };
  }
}

/** One rotation per refresh token within this context; parallel 401s share it. */
const inflightRefresh = new Map<string, Promise<RefreshOutcome>>();

/**
 * Refresh the session, tolerating a race with another context (popup,
 * content script, service worker) that rotated the same token first: that
 * context's winning token is already in storage, so a rejection is only
 * final when storage still holds the token we presented.
 */
async function refreshIdentity(base: string, current: Identity): Promise<RefreshOutcome> {
  if (!current.refreshToken) return { kind: "rejected" };
  const token = current.refreshToken;
  let pending = inflightRefresh.get(token);
  if (!pending) {
    pending = rotateRefreshToken(base, current).finally(() => inflightRefresh.delete(token));
    inflightRefresh.set(token, pending);
  }
  const outcome = await pending;
  if (outcome.kind === "ok") return outcome;
  const latest = await identity();
  if (latest?.refreshToken && latest.refreshToken !== token) {
    return { kind: "ok", identity: latest };
  }
  return outcome;
}

async function clearIdentity(): Promise<void> {
  // Same keys as signOut() in session.ts: a session the server ended must not
  // leave the previous account's cached ads or frequency history behind.
  await chrome.storage.local.remove([
    STORAGE_KEYS.IDENTITY,
    STORAGE_KEYS.AD_CACHE,
    STORAGE_KEYS.IMPRESSION_HISTORY,
    STORAGE_KEYS.PROMPT_COUNTER,
  ]);
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Seconds the server asked us to wait (429 Retry-After). */
    public retryAfterSec = 0,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { json?: unknown; compress?: boolean } = {},
): Promise<T> {
  const base = await getApiBase();
  let id = await identity();

  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");

  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    const payload = JSON.stringify(init.json);
    if (init.compress && payload.length > 1024 && typeof CompressionStream !== "undefined") {
      const stream = new Blob([payload])
        .stream()
        .pipeThrough(new CompressionStream("deflate"));
      body = await new Response(stream).blob();
      headers.set("Content-Encoding", "deflate");
      headers.set("Content-Type", "application/json");
    } else {
      body = payload;
      headers.set("Content-Type", "application/json");
    }
  }

  const send = (token: string | undefined): Promise<Response> => {
    const requestHeaders = new Headers(headers);
    if (token) requestHeaders.set("Authorization", `Bearer ${token}`);
    return fetch(`${base}${path}`, { ...init, headers: requestHeaders, body });
  };

  let res = await send(id?.accessToken);
  if (res.status === 401 && path !== "/auth/refresh") {
    const outcome: RefreshOutcome = id ? await refreshIdentity(base, id) : { kind: "rejected" };
    if (outcome.kind === "ok") {
      id = outcome.identity;
      res = await send(outcome.identity.accessToken);
    } else if (id && outcome.kind === "rejected") {
      // The server rejected the refresh token itself; clear local state so
      // the popup returns to sign-in instead of looping. An outage or rate
      // limit keeps the identity, so the next request can try again.
      await clearIdentity();
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let retryAfterSec = Number(res.headers.get("retry-after")) || 0;
    try {
      const parsed = JSON.parse(text) as { retryAfterSec?: unknown };
      if (typeof parsed.retryAfterSec === "number") retryAfterSec = parsed.retryAfterSec;
    } catch {
      // Body was not JSON; the header (or the default) is still usable.
    }
    throw new ApiError(res.status, text || res.statusText, Math.max(0, retryAfterSec));
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
