/**
 * Open an operator console session for the scripts (smoke, ui-check,
 * verification layer). Admin routes take `x-admin-session`, which only
 * `POST /admin/session` hands out against the key plus an authenticator code.
 *
 * Inputs, all from the environment:
 *   ADMIN_SESSION      an existing session token (from the console), used as is
 *   ADMIN_API_KEY      the operator key (first entry when several are listed)
 *   ADMIN_TOTP_SECRET  the key's authenticator secret (base32), or
 *   ADMIN_TOTP_FILE    a file holding it. When the key has no authenticator
 *                      yet and this is set, the helper enrols one and writes
 *                      the secret there (mode 600) so later runs can sign in.
 *
 * It never enrols without somewhere to keep the secret: that would lock the
 * key out of the console until `pnpm --filter @meantime/api mfa:reset`.
 * Secrets and tokens are never printed.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;

function base32Decode(input) {
  const clean = input.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const out = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("ADMIN_TOTP_SECRET is not base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 6238 TOTP, SHA-1, 6 digits: what every authenticator app computes. */
export function totp(secret, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / STEP_MS)));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}

function storedSecret() {
  if (process.env.ADMIN_TOTP_SECRET?.trim()) return process.env.ADMIN_TOTP_SECRET.trim();
  const file = process.env.ADMIN_TOTP_FILE;
  if (file && existsSync(file)) return readFileSync(file, "utf8").trim() || null;
  return null;
}

async function post(api, path, key, body) {
  const res = await fetch(`${api}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-key": key },
    body: JSON.stringify(body ?? {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON error page; the status says enough.
  }
  return { status: res.status, body: json };
}

/** A code for a step the API has not seen yet: confirm and sign-in refuse a replay. */
async function freshCode(secret, usedStep) {
  if (usedStep !== null && Math.floor(Date.now() / STEP_MS) <= usedStep) {
    await new Promise((resolve) => setTimeout(resolve, STEP_MS - (Date.now() % STEP_MS) + 250));
  }
  const now = Date.now();
  return { code: totp(secret, now), step: Math.floor(now / STEP_MS) };
}

/**
 * Resolve to `{ token, role }`, or throw an Error whose message says which
 * variable to set. `api` is the API base URL.
 */
export async function openOperatorSession(api, key) {
  if (process.env.ADMIN_SESSION?.trim()) {
    return { token: process.env.ADMIN_SESSION.trim(), role: "unknown" };
  }
  if (!key) throw new Error("set ADMIN_API_KEY (or ADMIN_SESSION) to act as an operator");
  const status = await post(api, "/admin/mfa/status", key);
  if (status.status !== 200 || !status.body) {
    throw new Error(`operator key refused (${status.status} ${status.body?.error ?? ""})`.trim());
  }

  if (!status.body.enrolled) {
    const file = process.env.ADMIN_TOTP_FILE;
    if (!file) {
      throw new Error(
        "this operator key has no authenticator yet; set ADMIN_TOTP_FILE to a path where the " +
          "script may keep the new secret, or enrol it in the console and set ADMIN_TOTP_SECRET",
      );
    }
    const enroll = await post(api, "/admin/mfa/enroll", key);
    if (enroll.status !== 200 || typeof enroll.body?.secret !== "string") {
      throw new Error(`authenticator enrolment failed (${enroll.status} ${enroll.body?.error ?? ""})`.trim());
    }
    writeFileSync(file, `${enroll.body.secret}\n`, { mode: 0o600 });
    const { code } = await freshCode(enroll.body.secret, null);
    const confirm = await post(api, "/admin/mfa/confirm", key, { code });
    if (confirm.status !== 200 || typeof confirm.body?.token !== "string") {
      throw new Error(`authenticator confirmation failed (${confirm.status} ${confirm.body?.error ?? ""})`.trim());
    }
    return { token: confirm.body.token, role: confirm.body.role };
  }

  const secret = storedSecret();
  if (!secret) {
    throw new Error(
      "this operator key has an authenticator; set ADMIN_TOTP_SECRET or ADMIN_TOTP_FILE, " +
        "or ADMIN_SESSION from a console sign-in",
    );
  }
  // Two runs inside one 30-second step share a code, and the API refuses a
  // replay: on a refusal, wait for the next step and try once more.
  let attempt = await freshCode(secret, null);
  for (let tries = 0; tries < 2; tries += 1) {
    const session = await post(api, "/admin/session", key, { code: attempt.code });
    if (session.status === 200 && typeof session.body?.token === "string") {
      return { token: session.body.token, role: session.body.role };
    }
    if (session.body?.error !== "invalid_mfa_code") {
      throw new Error(`operator sign-in failed (${session.status} ${session.body?.error ?? ""})`.trim());
    }
    attempt = await freshCode(secret, attempt.step);
  }
  throw new Error("operator sign-in failed: the authenticator code was refused twice");
}
