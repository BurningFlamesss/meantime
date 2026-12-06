import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/**
 * Load `apps/api/.env` when present. Values already present in process.env
 * are not overridden, so a real deployment environment always wins over the
 * file.
 *
 * Parsed per key rather than with `process.loadEnvFile`, which is all-or-
 * nothing: a single malformed line there would silently drop every later
 * line of the file, including secrets, and the failure is invisible because
 * the code never sees an error for well-formed prefixes. This parser skips
 * only the broken line.
 */
function loadDotEnv(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidatePaths = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "apps/api/.env"),
    path.resolve(here, "../.env"),
  ];
  const seen = new Set<string>();
  for (const envPath of candidatePaths) {
    if (!existsSync(envPath)) continue;
    let text: string;
    try {
      text = readFileSync(envPath, "utf8");
    } catch {
      continue; // Unreadable file: the shell environment still applies.
    }
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue; // malformed line — skip, don't drop the rest
      const key = line.slice(0, eq).trim();
      // `export KEY=...` from a shell-style env file is still a binding.
      const bareKey = key.startsWith("export ") ? key.slice(7).trim() : key;
      if (bareKey.length === 0 || seen.has(bareKey)) continue;
      let value = line.slice(eq + 1).trim();
      // Strip symmetric single/double quotes the way dotenv tools do.
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      seen.add(bareKey);
      if (process.env[bareKey] === undefined) process.env[bareKey] = value;
    }
  }
}

/**
 * A comma-separated list of operator keys. Blank entries are dropped; every
 * remaining key must look like a secret, so one weak key cannot hide in a
 * list of strong ones.
 */
const operatorKeyList = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? "")
      .split(",")
      .map((key) => key.trim())
      .filter((key) => key.length > 0),
  )
  .refine((keys) => keys.every((key) => key.length >= 16), "every key must be at least 16 characters");

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  LEASE_HMAC_SECRET: z.string().min(16),
  JWT_SECRET: z.string().min(16),
  S3_BUCKET: z.string().min(1),
  S3_ENDPOINT: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_REGION: z.string().default("us-east-1"),
  PORT: z.coerce.number().int().default(3001),
  /**
   * development keeps local conveniences (console-printed email links);
   * production requires SMTP for transactional email and never prints the
   * action links that stand in for it.
   */
  APP_MODE: z.enum(["development", "production"]).default("development"),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  /**
   * Comma-separated extension origins CORS accepts in production, e.g.
   * chrome-extension://<store id>. Development accepts any extension origin
   * so an unpacked build (whose id depends on its folder) works unchanged.
   */
  EXTENSION_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  /**
   * Reverse-proxy hops in front of the API (Caddy in infra/Caddyfile is 1).
   * 0 trusts no X-Forwarded-For header. Behind a proxy with 0, every request
   * looks like it came from the proxy, collapsing rate limits, geo clusters
   * and referral IP-overlap checks onto one address. A hop count rather than
   * `true`: trusting the whole header lets a client spoof its own address.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /**
   * Salt for IP equality hashes. A module-scope read would silently bake in
   * the placeholder for every deployment that forgets the variable, making
   * every stored ipHash brute-forceable over the IPv4 space — so it is part
   * of the validated environment and required to look like a real secret.
   */
  IP_HASH_SALT: z.string().min(16),
  /** Moderation classifier base URL. */
  LAYA_ENDPOINT: z.string().url().default("http://localhost:8000"),
  /** Disable to force `needs_review` for all campaign/task moderation. */
  LAYA_ENABLED: z
    .union([z.boolean(), z.string()])
    .default(true)
    .transform((v) => {
      if (typeof v === "boolean") return v;
      return v.toLowerCase() === "true" || v === "1";
    }),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  /**
   * Operator keys for /admin/*, comma separated so each person can hold their
   * own key and one can be revoked without rotating the rest. Admin keys
   * reach everything, money included. With neither list set the surface is
   * disabled (503).
   */
  ADMIN_API_KEY: operatorKeyList,
  /**
   * Reviewer keys: moderation only (campaigns, variants, tasks, insights).
   * No payouts, funds, merch, milestones, ledger or reversals.
   */
  REVIEW_API_KEY: operatorKeyList,
  /**
   * Where the hourly ledger check sends an alert when the books do not
   * balance. Unset: the failure is still logged and recorded in fraud_logs.
   */
  OPS_ALERT_EMAIL: z
    .string()
    .optional()
    .transform((v) => (v ? v.trim() : undefined))
    .pipe(z.string().email().optional()),
  /** Minutes between scheduled ledger checks; 0 turns the job off. */
  LEDGER_CHECK_INTERVAL_MINUTES: z.coerce.number().int().min(0).max(1440).default(60),
  /**
   * 32-byte key, base64, that seals merch shipping addresses (AES-256-GCM).
   * Unset: physical reward claims fail closed with 503 shipping_unavailable
   * rather than storing an address in plaintext. Generate with
   * `openssl rand -base64 32`. Rotating it makes open claims unreadable, so
   * fulfil or reject them first.
   */
  SHIPPING_ENCRYPTION_KEY: z
    .string()
    .optional()
    .refine(
      (v) => v === undefined || v === "" || Buffer.from(v, "base64").length === 32,
      "must be 32 bytes, base64 encoded",
    )
    .transform((v) => (v ? v : undefined)),
  /**
   * 32-byte key, base64, that seals authenticator-app (TOTP) secrets for
   * operators, users and advertisers (AES-256-GCM). Required in production:
   * the admin console needs two-step sign-in. In development, unset derives a
   * key from JWT_SECRET so a laptop works without one. Rotating it voids
   * every enrolment (each person re-enrols), so do it as a planned cut-over.
   */
  MFA_ENCRYPTION_KEY: z
    .string()
    .optional()
    .refine(
      (v) => v === undefined || v === "" || Buffer.from(v, "base64").length === 32,
      "must be 32 bytes, base64 encoded",
    )
    .transform((v) => (v ? v : undefined)),
  /**
   * Offline GeoIP: a DB-IP Lite (or MaxMind GeoLite2) country .mmdb file,
   * and optionally the ASN one. Lookups run in this process; the address is
   * never sent anywhere. Fetch with `pnpm geoip:update`. Unset: the file
   * that command writes (`apps/api/data/geoip/`), when it exists. Missing:
   * every visitor resolves to XX-UNKNOWN.
   */
  GEOIP_DB_PATH: z.string().optional().transform((v) => (v ? v : undefined)),
  GEOIP_ASN_DB_PATH: z.string().optional().transform((v) => (v ? v : undefined)),
  /**
   * How advertisers pay for a top-up (bank details, wire instructions). Shown
   * on the advertiser Funds panel next to each request's reference code.
   * Unset: the panel says to contact the operator.
   */
  // A single env line cannot hold newlines, so a literal "\n" stands in for one.
  FUNDING_INSTRUCTIONS: z
    .string()
    .max(2000)
    .optional()
    .transform((v) => (v ? v.replace(/\\n/g, "\n") : undefined)),
  /**
   * Stripe Checkout for card top-ups. Both keys are needed: without the
   * webhook secret a paid session could never be credited, so the card rail
   * stays off. A restricted key (`rk_`) needs Checkout Sessions write access.
   */
  STRIPE_SECRET_KEY: z
    .string()
    .optional()
    .refine((v) => !v || /^(sk|rk)_(test|live)_/.test(v), "must start with sk_ or rk_")
    .transform((v) => (v ? v : undefined)),
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .optional()
    .refine((v) => !v || v.startsWith("whsec_"), "must start with whsec_")
    .transform((v) => (v ? v : undefined)),
  /**
   * Optional card fee passed on to the advertiser as a separate checkout line
   * (290 + 30 = 2.9% + $0.30). Only the top-up amount is credited. Check your
   * local rules before surcharging cards; default 0.
   */
  STRIPE_FEE_BPS: z.coerce.number().int().min(0).max(1000).default(0),
  STRIPE_FEE_FIXED_CENTS: z.coerce.number().int().min(0).max(500).default(0),
  /**
   * Nepal QR rail: a static eSewa / Khalti / Fonepay / bank QR the advertiser
   * scans in their wallet app. An https URL or a path served by the web app
   * (`/funding/qr.png` in apps/web/public). Needs NPR_PER_USD too; an admin
   * confirms each payment by hand.
   */
  NEPAL_QR_IMAGE_URL: z
    .string()
    .max(500)
    .optional()
    .refine((v) => !v || /^https:\/\//.test(v) || /^\/[^/]/.test(v), "must be https:// or a /path")
    .transform((v) => (v ? v : undefined)),
  NEPAL_QR_INSTRUCTIONS: z
    .string()
    .max(1000)
    .optional()
    .transform((v) => (v ? v.replace(/\\n/g, "\n") : undefined)),
  /** Rupees per US dollar for the QR rail, e.g. 136.25. Stored as paisa. */
  NPR_PER_USD: z
    .string()
    .optional()
    .refine((v) => !v || (/^\d{1,4}(\.\d{1,2})?$/.test(v) && Number(v) > 0), "must be a rate like 136.25")
    .transform((v) => (v ? Math.round(Number(v) * 100) : undefined)),
  /** SMTP email configuration for verification emails (e.g. Gmail App Password). */
  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_SECURE: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (typeof v === "boolean") return v;
      if (typeof v === "string") return v.toLowerCase() === "true" || v === "1";
      return true;
    }),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default("MeanTime <noreply@meantime.tech>"),
});

export type Env = z.infer<typeof envSchema>;

/** A key listed as both admin and reviewer would be ambiguous; refuse it. */
function overlappingOperatorKeys(env: Env): boolean {
  const admin = new Set(env.ADMIN_API_KEY);
  return env.REVIEW_API_KEY.some((key) => admin.has(key));
}

/** The placeholders in .env.example; a deployment that kept one is unconfigured. */
const PLACEHOLDER_SECRET = /dev-only|change-?me|placeholder|example/i;
const PRODUCTION_SECRET_MIN = 32;

function isLocalOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";
  } catch {
    return true;
  }
}

export interface ProductionIssues {
  /** Refuse to start: the deployment would be broken or would leak. */
  errors: string[];
  /** Start, but say which feature is off. */
  warnings: string[];
}

/**
 * Settings that are fine on a laptop and wrong on a server. Only names and
 * reasons are reported, never values, so the result is safe to log.
 */
export function productionIssues(env: Env): ProductionIssues {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (env.APP_MODE !== "production") return { errors, warnings };

  if (!/^https:\/\/[^/]+$/.test(env.WEB_ORIGIN) || isLocalOrigin(env.WEB_ORIGIN)) {
    errors.push("WEB_ORIGIN must be the site's https origin with no path, e.g. https://meantime.tech");
  }
  const badExtension = env.EXTENSION_ORIGINS.find((origin) => !/^chrome-extension:\/\/[a-p]{32}$/.test(origin));
  if (badExtension !== undefined) {
    errors.push("EXTENSION_ORIGINS must list chrome-extension://<32-letter id> origins, comma-separated");
  }
  if (env.EXTENSION_ORIGINS.length === 0) {
    warnings.push("EXTENSION_ORIGINS is unset: CORS accepts no extension origin (the extension's own requests still work through its host permission)");
  }
  // The API speaks plain HTTP, so production always sits behind a TLS proxy.
  // With 0 hops every visitor shares the proxy's address and rate limits,
  // geo clusters and referral IP checks collapse onto it.
  if (env.TRUST_PROXY < 1) {
    errors.push("TRUST_PROXY must count the reverse proxies in front of the API (1 behind infra/Caddyfile)");
  }
  const secrets = {
    LEASE_HMAC_SECRET: env.LEASE_HMAC_SECRET,
    JWT_SECRET: env.JWT_SECRET,
    IP_HASH_SALT: env.IP_HASH_SALT,
  };
  for (const [name, value] of Object.entries(secrets)) {
    if (value.length < PRODUCTION_SECRET_MIN || PLACEHOLDER_SECRET.test(value)) {
      errors.push(`${name} must be a random secret of at least ${PRODUCTION_SECRET_MIN} characters (openssl rand -base64 48)`);
    }
  }
  // One leaked secret must not unlock another: a shared value would let a
  // forged lease double as a session token.
  if (new Set(Object.values(secrets)).size !== Object.keys(secrets).length) {
    errors.push("LEASE_HMAC_SECRET, JWT_SECRET and IP_HASH_SALT must all differ");
  }
  if ([...env.ADMIN_API_KEY, ...env.REVIEW_API_KEY].some((key) => PLACEHOLDER_SECRET.test(key))) {
    errors.push("ADMIN_API_KEY / REVIEW_API_KEY still hold a placeholder key");
  }
  // Fund top-ups, payouts and every final moderation decision wait for an
  // admin; without a key they would queue forever.
  if (env.ADMIN_API_KEY.length === 0) {
    errors.push("ADMIN_API_KEY must hold at least one operator key");
  }
  // The admin console needs two-step sign-in, and the dev fallback key is
  // derived from JWT_SECRET, so one leaked secret would expose both.
  if (!env.MFA_ENCRYPTION_KEY) {
    errors.push("MFA_ENCRYPTION_KEY must be set (openssl rand -base64 32); the admin console requires 2FA");
  }
  // Production never prints email links, so without SMTP nobody can verify
  // an address or reset a session.
  if (!env.SMTP_USER || !env.SMTP_PASS) {
    errors.push("SMTP_USER and SMTP_PASS must be set; production sends verification email");
  }
  // Port 465 speaks TLS from the first byte and 587 upgrades with STARTTLS.
  // A mismatched SMTP_SECURE never connects, and every email fails silently
  // in the background, so refuse it here instead.
  if (env.SMTP_PORT === 587 && env.SMTP_SECURE) {
    errors.push("SMTP_SECURE=true cannot connect on port 587 (STARTTLS); use SMTP_PORT=465, or SMTP_SECURE=false on 587");
  }
  if (env.SMTP_PORT === 465 && !env.SMTP_SECURE) {
    errors.push("SMTP_SECURE=false cannot connect on port 465 (implicit TLS); set SMTP_SECURE=true, or use SMTP_PORT=587");
  }
  if (Boolean(env.STRIPE_SECRET_KEY) !== Boolean(env.STRIPE_WEBHOOK_SECRET)) {
    warnings.push("card top-ups are off: STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are needed together");
  }
  if (env.STRIPE_SECRET_KEY?.includes("_test_")) {
    warnings.push("STRIPE_SECRET_KEY is a test-mode key; card top-ups will not take real payments");
  }

  if (!env.OPS_ALERT_EMAIL) {
    warnings.push("OPS_ALERT_EMAIL is unset: a ledger imbalance is only logged and recorded in fraud_logs");
  }
  if (env.LEDGER_CHECK_INTERVAL_MINUTES === 0) {
    warnings.push("the scheduled ledger check is off (LEDGER_CHECK_INTERVAL_MINUTES=0)");
  }
  if (!env.SHIPPING_ENCRYPTION_KEY) {
    warnings.push("SHIPPING_ENCRYPTION_KEY is unset: physical reward claims are refused");
  }
  if (!env.GEOIP_DB_PATH) {
    warnings.push("no GeoIP database (GEOIP_DB_PATH unset, none in apps/api/data/geoip): every visitor resolves to XX-UNKNOWN and geo targeting matches nobody (run pnpm geoip:update)");
  }
  if (!env.LAYA_ENABLED) {
    warnings.push("LAYA_ENABLED is off: admins review every submission without a recommendation");
  }
  if (env.DATABASE_URL.includes("postgres:postgres@")) {
    warnings.push("DATABASE_URL uses the default postgres password");
  }
  return { errors, warnings };
}

export function loadEnv(): Env {
  loadDotEnv();
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join(", ");
    throw new Error(`Invalid environment: ${missing}`);
  }
  if (overlappingOperatorKeys(parsed.data)) {
    throw new Error("Invalid environment: a key appears in both ADMIN_API_KEY and REVIEW_API_KEY");
  }
  const env = withDefaultGeoIp(parsed.data);
  const { errors } = productionIssues(env);
  if (errors.length > 0) {
    throw new Error(`Invalid production environment:\n  - ${errors.join("\n  - ")}`);
  }
  return env;
}

/** Where `pnpm geoip:update` writes by default; used when the env names none. */
function withDefaultGeoIp(env: Env): Env {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data/geoip");
  const fallback = (file: string) => {
    const candidate = path.join(dir, file);
    return existsSync(candidate) ? candidate : undefined;
  };
  return {
    ...env,
    GEOIP_DB_PATH: env.GEOIP_DB_PATH ?? fallback("dbip-country-lite.mmdb"),
    GEOIP_ASN_DB_PATH: env.GEOIP_ASN_DB_PATH ?? fallback("dbip-asn-lite.mmdb"),
  };
}
