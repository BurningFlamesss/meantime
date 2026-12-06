import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/**
 * Minimal Stripe client: Checkout Sessions over the REST API with `fetch`,
 * and webhook signature checks with node:crypto. No SDK, so no dependency
 * and nothing that runs on import.
 */

const STRIPE_API = "https://api.stripe.com/v1";
const REQUEST_TIMEOUT_MS = 10_000;
/** Stripe's own default: reject events signed more than 5 minutes ago. */
export const STRIPE_SIGNATURE_TOLERANCE_SEC = 300;

/**
 * Check a `Stripe-Signature` header (`t=...,v1=...[,v1=...]`): an
 * HMAC-SHA256 of `${t}.${rawBody}` with the endpoint secret. Several `v1`
 * values appear while a secret is being rolled; any one may match. Pure, so
 * the unit suite covers it.
 */
export function verifyStripeSignature(
  header: string | undefined,
  rawBody: string | Buffer,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
  toleranceSec: number = STRIPE_SIGNATURE_TOLERANCE_SEC,
): boolean {
  if (!header || !secret) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t" && /^\d{1,12}$/.test(value)) timestamp = Number(value);
    else if (key === "v1" && /^[0-9a-f]{64}$/.test(value)) signatures.push(value);
  }
  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const payload = Buffer.concat([
    Buffer.from(`${timestamp}.`, "utf8"),
    typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody,
  ]);
  const expected = createHmac("sha256", secret).update(payload).digest();
  return signatures.some((sig) => {
    const given = Buffer.from(sig, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Sign a payload the way Stripe does. Used by the unit suite and smoke test. */
export function signStripePayload(rawBody: string, secret: string, timestamp: number): string {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

export class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`stripe_${status}${code ? `_${code}` : ""}`);
  }
}

async function stripePost(
  secretKey: string,
  path: string,
  params: Record<string, string>,
  idempotencyKey?: string,
): Promise<unknown> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${secretKey}`,
    "content-type": "application/x-www-form-urlencoded",
  };
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  const res = await fetch(`${STRIPE_API}${path}`, {
    method: "POST",
    headers,
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = z.object({ error: z.object({ code: z.string().optional() }) }).safeParse(body);
    throw new StripeError(res.status, parsed.success ? (parsed.data.error.code ?? null) : null);
  }
  return body;
}

const sessionSchema = z.object({ id: z.string().startsWith("cs_"), url: z.string().url().nullable() });

export interface CheckoutLine {
  name: string;
  cents: number;
}

/** Create a one-off USD Checkout Session. Returns its id and hosted URL. */
export async function createCheckoutSession(
  secretKey: string,
  input: {
    fundRequestId: string;
    reference: string;
    lines: CheckoutLine[];
    successUrl: string;
    cancelUrl: string;
    expiresAt: number;
  },
): Promise<{ id: string; url: string }> {
  const params: Record<string, string> = {
    mode: "payment",
    client_reference_id: input.fundRequestId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    expires_at: String(input.expiresAt),
    "metadata[fund_request_id]": input.fundRequestId,
    "metadata[reference]": input.reference,
    "payment_intent_data[description]": `MeanTime top-up ${input.reference}`,
    "payment_intent_data[metadata][fund_request_id]": input.fundRequestId,
    "payment_intent_data[metadata][reference]": input.reference,
  };
  input.lines.forEach((line, i) => {
    params[`line_items[${i}][quantity]`] = "1";
    params[`line_items[${i}][price_data][currency]`] = "usd";
    params[`line_items[${i}][price_data][unit_amount]`] = String(line.cents);
    params[`line_items[${i}][price_data][product_data][name]`] = line.name;
  });
  const parsed = sessionSchema.parse(
    await stripePost(secretKey, "/checkout/sessions", params, `fund-${input.fundRequestId}`),
  );
  if (!parsed.url) throw new StripeError(502, "no_url");
  return { id: parsed.id, url: parsed.url };
}

async function stripeGet(secretKey: string, path: string): Promise<unknown> {
  const res = await fetch(`${STRIPE_API}${path}`, {
    headers: { authorization: `Bearer ${secretKey}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new StripeError(res.status, null);
  return body;
}

/**
 * Make sure a Checkout Session can no longer be paid. Stripe refuses to
 * expire a session that is not open, so on refusal the session is read back:
 * `expired` is as good as closed, `complete` means the money is already on
 * its way and the webhook will settle it.
 */
export async function closeCheckoutSession(
  secretKey: string,
  sessionId: string,
): Promise<"closed" | "paid" | "error"> {
  const path = `/checkout/sessions/${encodeURIComponent(sessionId)}`;
  try {
    await stripePost(secretKey, `${path}/expire`, {});
    return "closed";
  } catch (err) {
    if (!(err instanceof StripeError) || err.status >= 500) return "error";
  }
  try {
    const parsed = z.object({ status: z.string().nullable() }).safeParse(await stripeGet(secretKey, path));
    if (!parsed.success) return "error";
    if (parsed.data.status === "expired") return "closed";
    if (parsed.data.status === "complete") return "paid";
    return "error";
  } catch {
    return "error";
  }
}

/** The fields of a Checkout Session event the webhook acts on. */
export const checkoutEventSchema = z.object({
  id: z.string(),
  type: z.string(),
  data: z.object({
    object: z
      .object({
        id: z.string(),
        object: z.string(),
        payment_status: z.string().optional(),
        amount_total: z.number().int().nullable().optional(),
        currency: z.string().nullable().optional(),
        client_reference_id: z.string().nullable().optional(),
        payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullable().optional(),
      })
      .passthrough(),
  }),
});
