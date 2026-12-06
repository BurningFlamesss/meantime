import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { renderSVG } from "uqr";

/**
 * Two-step sign-in with an authenticator app (TOTP, RFC 6238: SHA-1, 30 s
 * steps, 6 digits, the parameters every common app assumes). Pure helpers
 * here; the routes own storage and rate limits.
 */
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Steps accepted either side of now, for clock drift between phone and server. */
export const TOTP_WINDOW = 1;
export const RECOVERY_CODE_COUNT = 10;
export const MFA_ISSUER = "MeanTime";
/** A pending second step after a correct password lasts this long. */
export const MFA_CHALLENGE_TTL_MS = 5 * 60_000;

export type MfaSubjectKind = "user" | "advertiser" | "operator";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** Decodes unpadded or padded base32, ignoring case and spaces. Null if malformed. */
export function base32Decode(input: string): Buffer | null {
  const clean = input.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) return null;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160-bit secret, the size RFC 4226 recommends for HMAC-SHA1. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

/** The 6-digit code for one time step (RFC 4226 dynamic truncation). */
export function hotp(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secret).update(message).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export function totpCode(base32Secret: string, nowMs: number): string | null {
  const secret = base32Decode(base32Secret);
  return secret ? hotp(secret, totpStep(nowMs)) : null;
}

/**
 * The step a valid code belongs to, or null. A step at or below
 * `lastUsedStep` is refused, so a code read over someone's shoulder cannot
 * be replayed inside its 90-second window.
 */
export function verifyTotp(
  base32Secret: string,
  code: string,
  nowMs: number,
  lastUsedStep: number | null,
): number | null {
  const presented = code.replace(/\s/g, "");
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(presented)) return null;
  const secret = base32Decode(base32Secret);
  if (!secret || secret.length === 0) return null;
  const now = totpStep(nowMs);
  let matched: number | null = null;
  // Check every step in the window (no early exit) so timing does not reveal which one matched.
  for (let step = now - TOTP_WINDOW; step <= now + TOTP_WINDOW; step++) {
    const expected = Buffer.from(hotp(secret, step));
    if (timingSafeEqual(expected, Buffer.from(presented)) && matched === null) matched = step;
  }
  if (matched === null) return null;
  if (lastUsedStep !== null && matched <= lastUsedStep) return null;
  return matched;
}

export function otpauthUri(account: string, base32Secret: string): string {
  const label = encodeURIComponent(`${MFA_ISSUER}:${account}`);
  const params = new URLSearchParams({
    secret: base32Secret,
    issuer: MFA_ISSUER,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * The enrolment QR as an SVG data URL. Rendered on the server so the secret
 * never goes to a third-party QR service; the client shows it in an <img>.
 */
export function qrDataUrl(uri: string): string {
  const svg = renderSVG(uri, { border: 2, whiteColor: "#ffffff", blackColor: "#000000" });
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/* ----------------------------- recovery codes ----------------------------- */

const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

/** Ten one-time codes like `k7d2m-q9xwa`, 50 bits each. Shown once, stored hashed. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    let raw = "";
    for (let i = 0; i < 10; i++) raw += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(`mt-recovery|${normalizeRecoveryCode(code)}`).digest("hex");
}

/** True when `code` looks like a recovery code rather than a 6-digit TOTP. */
export function isRecoveryCodeShape(code: string): boolean {
  return normalizeRecoveryCode(code).length === 10 && !/^\d+$/.test(code.trim());
}

/**
 * The stored hashes with `code` removed, or null when it is not one of them.
 * Compared in constant time per entry.
 */
export function consumeRecoveryCode(hashes: readonly string[], code: string): string[] | null {
  const presented = Buffer.from(hashRecoveryCode(code), "hex");
  let index = -1;
  hashes.forEach((hash, i) => {
    const stored = Buffer.from(hash, "hex");
    if (stored.length === presented.length && timingSafeEqual(stored, presented) && index < 0) {
      index = i;
    }
  });
  if (index < 0) return null;
  return hashes.filter((_, i) => i !== index);
}

/* --------------------------------- sealing -------------------------------- */

const SEAL_VERSION = "v1";

function keyFrom(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new Error("MFA key must be 32 bytes");
  return key;
}

/**
 * The TOTP secret sealed with AES-256-GCM (`v1.<iv>.<tag>.<ct>`), bound to
 * its owner as associated data: a row copied onto another account will not
 * open. A database dump alone cannot mint codes.
 */
export function sealMfaSecret(base64Key: string, owner: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(base64Key), iv);
  cipher.setAAD(Buffer.from(`mfa|${owner}`, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [SEAL_VERSION, iv, cipher.getAuthTag(), ciphertext]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

export function openMfaSecret(base64Key: string, owner: string, sealed: string): string | null {
  const [version, iv, tag, ciphertext, extra] = sealed.split(".");
  if (version !== SEAL_VERSION || !iv || !tag || !ciphertext || extra !== undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFrom(base64Key), Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(`mfa|${owner}`, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function mfaOwner(kind: MfaSubjectKind, subjectId: string): string {
  return `${kind}:${subjectId}`;
}

/* ---------------------------- sign-in challenge ---------------------------- */

/**
 * After a correct password on an account with 2FA, the client gets this
 * short-lived token instead of a session. It is stateless (HMAC, like the
 * password-reset token) and bound to a fingerprint of the password hash, so
 * a password change voids every pending challenge.
 */
function challengeMac(
  secret: string,
  kind: "user" | "advertiser",
  subjectId: string,
  expiresAt: number,
  passwordHash: string,
): Buffer {
  const fingerprint = createHash("sha256").update(passwordHash).digest("hex");
  return createHmac("sha256", secret)
    .update(`mfa_challenge|${kind}|${subjectId}|${expiresAt}|${fingerprint}`)
    .digest();
}

export function signMfaChallenge(
  secret: string,
  kind: "user" | "advertiser",
  subjectId: string,
  passwordHash: string,
  nowMs: number,
): string {
  const expiresAt = nowMs + MFA_CHALLENGE_TTL_MS;
  const payload = Buffer.from(`${kind}.${subjectId}.${expiresAt}`).toString("base64url");
  const mac = challengeMac(secret, kind, subjectId, expiresAt, passwordHash).toString("base64url");
  return `${payload}.${mac}`;
}

export interface MfaChallenge {
  kind: "user" | "advertiser";
  subjectId: string;
  expiresAt: number;
  mac: Buffer;
}

export function parseMfaChallenge(token: string): MfaChallenge | null {
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const [kind, subjectId, expires, more] = Buffer.from(payload, "base64url").toString("utf8").split(".");
  if (more !== undefined || (kind !== "user" && kind !== "advertiser")) return null;
  if (!subjectId || !/^[0-9a-f-]{36}$/i.test(subjectId)) return null;
  const expiresAt = Number(expires);
  if (!Number.isSafeInteger(expiresAt)) return null;
  return { kind, subjectId, expiresAt, mac: Buffer.from(mac, "base64url") };
}

/** True when the challenge is unexpired and was signed for this password hash. */
export function verifyMfaChallenge(
  secret: string,
  challenge: MfaChallenge,
  passwordHash: string,
  nowMs: number,
): boolean {
  if (challenge.expiresAt < nowMs) return false;
  const expected = challengeMac(
    secret,
    challenge.kind,
    challenge.subjectId,
    challenge.expiresAt,
    passwordHash,
  );
  return expected.length === challenge.mac.length && timingSafeEqual(expected, challenge.mac);
}
