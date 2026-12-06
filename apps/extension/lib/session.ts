import { getApiBase } from "./api-client";
import { IS_DEV_MODE } from "./mode";
import { STORAGE_KEYS, storageGet, storageSet, uuidv4, type Identity } from "./storage";

const INSTALL_ID_KEY = "install_id";

/** Local SHA-256 so the popup does not pull the whole shared package. */
async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export type AuthMode = "login" | "register";

interface AuthResponse {
  userId: string;
  deviceId: string | null;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: number;
}

/**
 * A stable, random per-install id. It is the only device signal sent at auth
 * time: no canvas/WebGL fingerprinting, no hardware identifiers. The server
 * hashes the derived fingerprint and stores only that hash.
 */
async function installId(): Promise<string> {
  let id = await storageGet<string | null>(INSTALL_ID_KEY, null);
  if (!id) {
    id = uuidv4();
    await storageSet(INSTALL_ID_KEY, id);
  }
  return id;
}

/** A refused sign-in: `message` is for the user, `code` is the API's error code. */
export class AuthError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

function errorCode(body: string): string {
  try {
    return (JSON.parse(body) as { error?: string }).error ?? "";
  } catch {
    // Non-JSON error body; fall back to the status.
    return "";
  }
}

function authErrorMessage(status: number, code: string): string {
  if (status === 409 || code === "email_taken") {
    return "That email already has an account. Sign in instead.";
  }
  if (code === "invalid_mfa_code") {
    return "That code did not work. Use the current 6-digit code or a recovery code.";
  }
  if (code === "mfa_challenge_expired") {
    return "That sign-in took too long. Enter your password again.";
  }
  if (status === 401 || code === "invalid_credentials") {
    return "Email or password is incorrect.";
  }
  if (status === 429) return "Too many attempts. Try again in a few minutes.";
  if (status === 400 || code === "validation_failed") {
    return "Check your email and use a password of at least 10 characters.";
  }
  // The server answered, so "could not reach" would send people checking the
  // wrong thing.
  if (status >= 500) return "The MeanTime server had a problem. Try again in a moment.";
  return `Sign-in failed (HTTP ${status}). Try again.`;
}

/**
 * Only development builds have a server URL field to point at, so name the
 * URL there: a wrong saved server otherwise looks exactly like a stopped API.
 */
function unreachableMessage(base: string): string {
  return IS_DEV_MODE
    ? `Could not reach the MeanTime server at ${base}. Check that the API is running, or change the URL in Server settings.`
    : "Could not reach MeanTime. Check your connection and try again.";
}

/** Two-step sign-in is on: the password was right, a code is still needed. */
export interface MfaChallenge {
  mfaToken: string;
  email: string;
}

export type AuthResult =
  { kind: "signed_in"; identity: Identity } | { kind: "mfa"; challenge: MfaChallenge };

async function deviceSignals(): Promise<{ deviceId: string; fingerprintHash: string }> {
  const deviceId = await installId();
  return { deviceId, fingerprintHash: await sha256Hex(`mt-install:${deviceId}`) };
}

async function postAuth(path: string, body: Record<string, unknown>): Promise<unknown> {
  const base = await getApiBase();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    // fetch rejects (the browser's bare "Failed to fetch") when the server is
    // down or the build's host grants do not cover it; say that plainly.
    throw new AuthError(unreachableMessage(base), "network_error");
  }
  if (!res.ok) {
    const code = errorCode(await res.text().catch(() => ""));
    throw new AuthError(authErrorMessage(res.status, code), code);
  }
  return res.json();
}

async function storeSession(
  data: Partial<AuthResponse>,
  deviceId: string,
  email: string,
): Promise<Identity> {
  if (!data.userId || !data.accessToken || !data.refreshToken || !data.refreshExpiresAt) {
    throw new Error("The server returned an incomplete session. Try again.");
  }
  const identity: Identity = {
    userId: data.userId,
    deviceId: data.deviceId ?? deviceId,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    tokenExpiresAt: data.refreshExpiresAt,
    email,
  };
  await storageSet(STORAGE_KEYS.IDENTITY, identity);
  return identity;
}

export async function authenticate(
  mode: AuthMode,
  email: string,
  password: string,
): Promise<AuthResult> {
  const normalized = email.trim().toLowerCase();
  const { deviceId, fingerprintHash } = await deviceSignals();
  const data = (await postAuth(`/auth/${mode}`, {
    email: normalized,
    password,
    deviceId,
    fingerprintHash,
  })) as Partial<AuthResponse> & { mfaRequired?: boolean; mfaToken?: string };
  if (data.mfaRequired && data.mfaToken) {
    return { kind: "mfa", challenge: { mfaToken: data.mfaToken, email: normalized } };
  }
  return { kind: "signed_in", identity: await storeSession(data, deviceId, normalized) };
}

/** Second step: the code from the authenticator app, or a recovery code. */
export async function verifyMfa(challenge: MfaChallenge, code: string): Promise<Identity> {
  const { deviceId, fingerprintHash } = await deviceSignals();
  const data = (await postAuth("/auth/mfa/verify", {
    mfaToken: challenge.mfaToken,
    code: code.replace(/\s+/g, "").toLowerCase(),
    deviceId,
    fingerprintHash,
  })) as Partial<AuthResponse>;
  return storeSession(data, deviceId, challenge.email);
}

/** Revoke the session server-side, then remove it locally. */
export async function signOut(): Promise<void> {
  const identity = await storageGet<Identity | null>(STORAGE_KEYS.IDENTITY, null);
  if (identity?.refreshToken) {
    try {
      const base = await getApiBase();
      await fetch(`${base}/auth/logout`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: identity.refreshToken }),
      });
    } catch {
      // Offline logout still clears local state.
    }
  }
  // Drop per-account ad state too: a signed-out install or a different account
  // must not inherit the previous user's cached ads or frequency history.
  await chrome.storage.local.remove([
    STORAGE_KEYS.IDENTITY,
    STORAGE_KEYS.AD_CACHE,
    STORAGE_KEYS.IMPRESSION_HISTORY,
    STORAGE_KEYS.PROMPT_COUNTER,
  ]);
}
