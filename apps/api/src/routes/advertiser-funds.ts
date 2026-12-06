import type { FastifyInstance } from "fastify";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  FUNDING,
  cardSurchargeMicro,
  fundCheckoutSchema,
  fundPaidSchema,
  fundRequestSchema,
  nprMinorForUsdMicro,
} from "@meantime/shared";
import { advertiserFundRequests, campaigns } from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { requireAdvertiser } from "../context.js";
import type { Env } from "../env.js";
import { ACCOUNTS, balanceOf } from "../ledger.js";
import { logFraud } from "../fraud/trust.js";
import { rateLimit } from "../rate-limit.js";
import { approveFundRequest } from "../funding.js";
import {
  StripeError,
  checkoutEventSchema,
  createCheckoutSession,
  closeCheckoutSession,
  verifyStripeSignature,
} from "../stripe.js";

// Crockford base32 without I, L, O, U: easy to read aloud and to type into a
// bank's "reference" field without ambiguity.
const REFERENCE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function newReference(): string {
  const bytes = randomBytes(8);
  let out = "";
  for (const byte of bytes) out += REFERENCE_ALPHABET[byte % 32] ?? "0";
  return `MT-${out}`;
}

/** Which payment rails this deployment offers, from its env. */
function rails(env: Env) {
  const stripe =
    env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET
      ? { feeBps: env.STRIPE_FEE_BPS, feeFixedCents: env.STRIPE_FEE_FIXED_CENTS }
      : null;
  const nepalQr =
    env.NEPAL_QR_IMAGE_URL && env.NPR_PER_USD
      ? {
          imageUrl: env.NEPAL_QR_IMAGE_URL,
          instructions: env.NEPAL_QR_INSTRUCTIONS ?? null,
          paisaPerUsd: env.NPR_PER_USD,
          currency: FUNDING.NEPAL_CURRENCY,
        }
      : null;
  return { stripe, nepalQr };
}

function serialize(row: typeof advertiserFundRequests.$inferSelect) {
  return {
    ...row,
    amountMicro: row.amountMicro.toString(),
    surchargeMicro: row.surchargeMicro.toString(),
    localAmountMinor: row.localAmountMinor?.toString() ?? null,
  };
}

/**
 * Advertiser funding. A campaign can be built and approved before any money
 * moves; it only serves once the balance covers a view. Two kinds of rail:
 *
 * - Card, through Stripe Checkout. The advertiser pays on Stripe's page and
 *   the signed webhook (`POST /webhooks/stripe`) credits the ledger. Nothing
 *   the browser sends can credit a balance.
 * - Manual: bank, wire, or a Nepal wallet QR. The advertiser pays outside the
 *   system quoting the issued reference, and an admin credits the ledger once
 *   the money has actually arrived (`POST /admin/funds/:id/review`).
 */
export async function advertiserFundRoutes(app: FastifyInstance, ctx: AppContext) {
  /**
   * A Checkout Session dies after FUNDING.STRIPE_SESSION_TTL_SEC. If its
   * `expired` webhook was missed, the request would sit in `pending` and
   * count against MAX_PENDING forever; close it here. A late payment still
   * lands: the webhook may approve a `cancelled` card request.
   */
  async function sweepStaleCheckouts(advertiserId: string) {
    const cutoff = new Date(Date.now() - (FUNDING.STRIPE_SESSION_TTL_SEC + 15 * 60) * 1000);
    await ctx.db
      .update(advertiserFundRequests)
      .set({ status: "cancelled", resolvedAt: new Date(), reviewerNotes: "Checkout expired" })
      .where(
        and(
          eq(advertiserFundRequests.advertiserId, advertiserId),
          eq(advertiserFundRequests.method, "stripe"),
          eq(advertiserFundRequests.status, "pending"),
          lt(advertiserFundRequests.requestedAt, cutoff),
        ),
      );
  }

  async function openRequests(advertiserId: string): Promise<number> {
    const [open] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(advertiserFundRequests)
      .where(
        and(
          eq(advertiserFundRequests.advertiserId, advertiserId),
          eq(advertiserFundRequests.status, "pending"),
        ),
      );
    return open?.n ?? 0;
  }

  async function ownsCampaign(advertiserId: string, campaignId: string): Promise<boolean> {
    const [owned] = await ctx.db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.advertiserId, advertiserId)))
      .limit(1);
    return Boolean(owned);
  }

  /** Insert with a fresh reference. A collision is astronomically unlikely; retry once. */
  async function insertRequest(values: Omit<typeof advertiserFundRequests.$inferInsert, "reference">) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [created] = await ctx.db
          .insert(advertiserFundRequests)
          .values({ ...values, reference: newReference() })
          .returning();
        if (created) return created;
      } catch (err) {
        if (attempt === 1) throw err;
      }
    }
    return null;
  }

  app.get("/advertiser/funds", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    await sweepStaleCheckouts(auth.advertiserId);
    const [balance, requests, [spent]] = await Promise.all([
      balanceOf(ctx.db, ACCOUNTS.advertiser(auth.advertiserId)),
      ctx.db
        .select({
          id: advertiserFundRequests.id,
          amountMicro: advertiserFundRequests.amountMicro,
          surchargeMicro: advertiserFundRequests.surchargeMicro,
          method: advertiserFundRequests.method,
          reference: advertiserFundRequests.reference,
          payerReference: advertiserFundRequests.payerReference,
          localAmountMinor: advertiserFundRequests.localAmountMinor,
          localCurrency: advertiserFundRequests.localCurrency,
          paidReportedAt: advertiserFundRequests.paidReportedAt,
          campaignId: advertiserFundRequests.campaignId,
          campaignName: campaigns.name,
          status: advertiserFundRequests.status,
          receiptReference: advertiserFundRequests.receiptReference,
          requestedAt: advertiserFundRequests.requestedAt,
          resolvedAt: advertiserFundRequests.resolvedAt,
          reviewerNotes: advertiserFundRequests.reviewerNotes,
        })
        .from(advertiserFundRequests)
        .leftJoin(campaigns, eq(advertiserFundRequests.campaignId, campaigns.id))
        .where(eq(advertiserFundRequests.advertiserId, auth.advertiserId))
        .orderBy(desc(advertiserFundRequests.requestedAt))
        .limit(25),
      ctx.db.execute<{ spent: string }>(
        sql`select coalesce(-sum(amount_micro), 0)::text as spent from ledger_entries
            where account = ${ACCOUNTS.advertiser(auth.advertiserId)} and entry_type = 'advertiser_spend'`,
      ).then((r) => r.rows),
    ]);
    return {
      balanceMicro: balance.toString(),
      spentMicro: spent?.spent ?? "0",
      // The reviewer's note is internal on an approval; on a rejection or an
      // expired checkout it is the reason the advertiser needs to act on.
      requests: requests.map(({ reviewerNotes, ...r }) => ({
        ...r,
        reason: r.status === "rejected" || r.status === "cancelled" ? reviewerNotes : null,
        amountMicro: r.amountMicro.toString(),
        surchargeMicro: r.surchargeMicro.toString(),
        localAmountMinor: r.localAmountMinor?.toString() ?? null,
      })),
      instructions: ctx.env.FUNDING_INSTRUCTIONS ?? null,
      rails: rails(ctx.env),
      limits: {
        minMicro: FUNDING.MIN_DEPOSIT_MICRO,
        maxMicro: FUNDING.MAX_DEPOSIT_MICRO,
        maxPending: FUNDING.MAX_PENDING,
        methods: FUNDING.METHODS,
      },
    };
  });

  /** Open a manual top-up: bank, wire, Nepal QR or other. An admin confirms it. */
  app.post("/advertiser/funds", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    if (!(await rateLimit(req, reply, "advertiser_funds", 10, 3_600_000, auth.advertiserId))) return;
    const body = fundRequestSchema.parse(req.body);

    const nepalQr = rails(ctx.env).nepalQr;
    if (body.method === "nepal_qr" && !nepalQr) {
      return reply.code(503).send({ error: "nepal_qr_unavailable" });
    }

    // Pay-after-approval: the request may name the campaign it is meant to
    // put live. It is a label for the advertiser and the reviewer only; the
    // credit still lands on the advertiser balance that every campaign of
    // theirs draws from.
    if (body.campaignId && !(await ownsCampaign(auth.advertiserId, body.campaignId))) {
      return reply.code(404).send({ error: "campaign_not_found" });
    }
    await sweepStaleCheckouts(auth.advertiserId);
    if ((await openRequests(auth.advertiserId)) >= FUNDING.MAX_PENDING) {
      return reply.code(409).send({ error: "too_many_pending", max: FUNDING.MAX_PENDING });
    }

    // The rupee amount is fixed when the request opens, so a later rate
    // change cannot alter what the advertiser was asked to pay.
    const local =
      body.method === "nepal_qr" && nepalQr
        ? {
            localAmountMinor: nprMinorForUsdMicro(body.amountMicro, nepalQr.paisaPerUsd),
            localCurrency: nepalQr.currency,
          }
        : {};
    const created = await insertRequest({
      advertiserId: auth.advertiserId,
      amountMicro: BigInt(body.amountMicro),
      method: body.method,
      payerReference: body.payerReference?.trim() || null,
      campaignId: body.campaignId ?? null,
      ...local,
    });
    if (!created) return reply.code(500).send({ error: "internal_error" });
    await logFraud(ctx.db, {
      severity: "info",
      rule: "advertiser_fund_requested",
      detail: {
        fundRequestId: created.id,
        advertiserId: auth.advertiserId,
        method: created.method,
        amountMicro: created.amountMicro.toString(),
      },
    });
    return reply.code(201).send({
      ...serialize(created),
      instructions:
        created.method === "nepal_qr" ? (nepalQr?.instructions ?? null) : (ctx.env.FUNDING_INSTRUCTIONS ?? null),
    });
  });

  /**
   * Card top-up. Opens a pending `stripe` request and a Stripe Checkout
   * Session for it, and returns the hosted payment page. The balance is
   * credited only by the signed webhook, never by the browser coming back to
   * the success URL.
   */
  app.post("/advertiser/funds/checkout", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const stripe = rails(ctx.env).stripe;
    const secretKey = ctx.env.STRIPE_SECRET_KEY;
    if (!stripe || !secretKey) return reply.code(503).send({ error: "stripe_unavailable" });
    if (!(await rateLimit(req, reply, "advertiser_funds", 10, 3_600_000, auth.advertiserId))) return;
    const body = fundCheckoutSchema.parse(req.body);

    if (body.campaignId && !(await ownsCampaign(auth.advertiserId, body.campaignId))) {
      return reply.code(404).send({ error: "campaign_not_found" });
    }
    await sweepStaleCheckouts(auth.advertiserId);
    if ((await openRequests(auth.advertiserId)) >= FUNDING.MAX_PENDING) {
      return reply.code(409).send({ error: "too_many_pending", max: FUNDING.MAX_PENDING });
    }

    const surcharge = cardSurchargeMicro(body.amountMicro, stripe.feeBps, stripe.feeFixedCents);
    const created = await insertRequest({
      advertiserId: auth.advertiserId,
      amountMicro: BigInt(body.amountMicro),
      surchargeMicro: BigInt(surcharge),
      method: "stripe",
      campaignId: body.campaignId ?? null,
    });
    if (!created) return reply.code(500).send({ error: "internal_error" });

    const origin = ctx.env.WEB_ORIGIN.replace(/\/$/, "");
    const lines = [{ name: "MeanTime ad balance", cents: body.amountMicro / 10_000 }];
    if (surcharge > 0) lines.push({ name: "Card processing fee", cents: surcharge / 10_000 });
    try {
      const session = await createCheckoutSession(secretKey, {
        fundRequestId: created.id,
        reference: created.reference,
        lines,
        successUrl: `${origin}/advertiser?funds=paid&ref=${encodeURIComponent(created.reference)}`,
        cancelUrl: `${origin}/advertiser?funds=cancelled&ref=${encodeURIComponent(created.reference)}`,
        expiresAt: Math.floor(Date.now() / 1000) + FUNDING.STRIPE_SESSION_TTL_SEC,
      });
      await ctx.db
        .update(advertiserFundRequests)
        .set({ processorSessionId: session.id })
        .where(eq(advertiserFundRequests.id, created.id));
      await logFraud(ctx.db, {
        severity: "info",
        rule: "advertiser_fund_requested",
        detail: {
          fundRequestId: created.id,
          advertiserId: auth.advertiserId,
          method: "stripe",
          amountMicro: created.amountMicro.toString(),
        },
      });
      return reply.code(201).send({ id: created.id, reference: created.reference, url: session.url });
    } catch (err) {
      // No session, so nothing can be paid: close the request at once.
      await ctx.db
        .update(advertiserFundRequests)
        .set({ status: "cancelled", resolvedAt: new Date(), reviewerNotes: "Checkout could not start" })
        .where(eq(advertiserFundRequests.id, created.id));
      req.log.warn({ code: err instanceof StripeError ? err.message : "stripe_unreachable" }, "stripe checkout failed");
      return reply.code(502).send({ error: "stripe_error" });
    }
  });

  /**
   * "I've paid" for a manual top-up: the wallet or bank transaction id, so
   * the admin can find the payment. It records a claim, never a credit.
   */
  app.post("/advertiser/funds/:id/paid", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    if (!(await rateLimit(req, reply, "advertiser_funds_paid", 20, 3_600_000, auth.advertiserId))) return;
    const { id } = req.params as { id: string };
    const body = fundPaidSchema.parse(req.body);
    const [updated] = await ctx.db
      .update(advertiserFundRequests)
      .set({ payerReference: body.payerReference, paidReportedAt: new Date() })
      .where(
        and(
          eq(advertiserFundRequests.id, id),
          eq(advertiserFundRequests.advertiserId, auth.advertiserId),
          eq(advertiserFundRequests.status, "pending"),
          sql`${advertiserFundRequests.method} <> 'stripe'`,
        ),
      )
      .returning();
    if (!updated) return reply.code(404).send({ error: "not_found" });
    return serialize(updated);
  });

  app.post("/advertiser/funds/:id/cancel", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    const [request] = await ctx.db
      .select({
        method: advertiserFundRequests.method,
        processorSessionId: advertiserFundRequests.processorSessionId,
      })
      .from(advertiserFundRequests)
      .where(
        and(
          eq(advertiserFundRequests.id, id),
          eq(advertiserFundRequests.advertiserId, auth.advertiserId),
          eq(advertiserFundRequests.status, "pending"),
        ),
      )
      .limit(1);
    if (!request) return reply.code(404).send({ error: "not_found" });

    // Expire the Checkout Session first, so the page cannot be paid after the
    // request is closed. Stripe refuses once the session is complete: the
    // payment is in flight and the webhook will settle it.
    if (request.method === "stripe" && request.processorSessionId && ctx.env.STRIPE_SECRET_KEY) {
      const closed = await closeCheckoutSession(ctx.env.STRIPE_SECRET_KEY, request.processorSessionId);
      if (closed === "paid") return reply.code(409).send({ error: "payment_in_progress" });
      if (closed === "error") return reply.code(502).send({ error: "stripe_error" });
    }

    const [updated] = await ctx.db
      .update(advertiserFundRequests)
      .set({ status: "cancelled", resolvedAt: new Date() })
      .where(
        and(
          eq(advertiserFundRequests.id, id),
          eq(advertiserFundRequests.advertiserId, auth.advertiserId),
          eq(advertiserFundRequests.status, "pending"),
        ),
      )
      .returning({ id: advertiserFundRequests.id, status: advertiserFundRequests.status });
    if (!updated) return reply.code(404).send({ error: "not_found" });
    return updated;
  });

  // The webhook needs the exact bytes Stripe signed, so it lives in its own
  // scope with a raw-body JSON parser; every other route keeps the default.
  await app.register(async (scope) => {
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => {
      done(null, body);
    });
    scope.post("/webhooks/stripe", async (req, reply) => {
      const secret = ctx.env.STRIPE_WEBHOOK_SECRET;
      if (!secret) return reply.code(503).send({ error: "stripe_unavailable" });
      const raw = req.body;
      if (!Buffer.isBuffer(raw)) return reply.code(400).send({ error: "invalid_body" });
      const header = req.headers["stripe-signature"];
      if (!verifyStripeSignature(typeof header === "string" ? header : undefined, raw, secret)) {
        return reply.code(400).send({ error: "bad_signature" });
      }
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw.toString("utf8"));
      } catch {
        return reply.code(400).send({ error: "invalid_body" });
      }
      const event = checkoutEventSchema.safeParse(parsedJson);
      // A signed event of a shape we do not handle is acknowledged, so
      // Stripe stops retrying it.
      if (!event.success || event.data.data.object.object !== "checkout.session") {
        return { received: true };
      }
      const session = event.data.data.object;

      switch (event.data.type) {
        case "checkout.session.completed":
          // Bank debits and similar arrive `unpaid` and settle later through
          // `async_payment_succeeded`.
          if (session.payment_status !== "paid") return { received: true };
          await settleCheckout(session, event.data.id);
          return { received: true };
        case "checkout.session.async_payment_succeeded":
          await settleCheckout(session, event.data.id);
          return { received: true };
        case "checkout.session.expired":
        case "checkout.session.async_payment_failed":
          await ctx.db
            .update(advertiserFundRequests)
            .set({
              status: "cancelled",
              resolvedAt: new Date(),
              reviewerNotes: event.data.type === "checkout.session.expired" ? "Checkout expired" : "Card payment failed",
            })
            .where(
              and(
                eq(advertiserFundRequests.processorSessionId, session.id),
                eq(advertiserFundRequests.status, "pending"),
              ),
            );
          return { received: true };
        default:
          return { received: true };
      }
    });
  });

  /**
   * Credit a paid Checkout Session. Matched by session id only, and only
   * when Stripe's charged total and currency equal what was asked for.
   * Anything that does not line up is left for an admin with a critical log:
   * money was taken, so silence is never right.
   */
  async function settleCheckout(
    session: { id: string; amount_total?: number | null; currency?: string | null; payment_intent?: string | { id: string } | null },
    eventId: string,
  ) {
    const [request] = await ctx.db
      .select()
      .from(advertiserFundRequests)
      .where(eq(advertiserFundRequests.processorSessionId, session.id))
      .limit(1);
    if (!request || request.method !== "stripe") {
      await logFraud(ctx.db, {
        severity: "critical",
        rule: "stripe_paid_unmatched",
        detail: { sessionId: session.id, eventId, amountTotal: session.amount_total ?? null },
      });
      return;
    }
    const expectedCents = (request.amountMicro + request.surchargeMicro) / 10_000n;
    if (session.currency !== "usd" || BigInt(session.amount_total ?? -1) !== expectedCents) {
      await logFraud(ctx.db, {
        severity: "critical",
        rule: "stripe_amount_mismatch",
        detail: {
          fundRequestId: request.id,
          sessionId: session.id,
          expectedCents: expectedCents.toString(),
          amountTotal: session.amount_total ?? null,
          currency: session.currency ?? null,
        },
      });
      return;
    }
    const paymentIntent =
      typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? session.id);

    const credited = await ctx.db.transaction((tx) =>
      approveFundRequest(tx, request.id, {
        receiptReference: paymentIntent,
        reviewerNotes: "Paid by card (Stripe Checkout)",
        from: ["pending", "cancelled"],
        memo: "Advertiser top-up paid by card",
      }),
    );
    if (credited) {
      await logFraud(ctx.db, {
        severity: "info",
        rule: "stripe_fund_credited",
        detail: {
          fundRequestId: request.id,
          advertiserId: request.advertiserId,
          amountMicro: request.amountMicro.toString(),
          paymentIntent,
        },
      });
      return;
    }
    // Already approved is a webhook retry: nothing to do. Rejected means an
    // admin closed it and the card was charged anyway: refund or credit by hand.
    const [now] = await ctx.db
      .select({ status: advertiserFundRequests.status })
      .from(advertiserFundRequests)
      .where(eq(advertiserFundRequests.id, request.id))
      .limit(1);
    if (now?.status === "rejected") {
      await logFraud(ctx.db, {
        severity: "critical",
        rule: "stripe_paid_on_rejected",
        detail: { fundRequestId: request.id, sessionId: session.id, paymentIntent },
      });
    }
  }
}
