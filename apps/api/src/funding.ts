import { and, eq, inArray, ne } from "drizzle-orm";
import { advertiserFundRequests } from "@meantime/shared/db";
import { ACCOUNTS, postTransfer, type LedgerTx } from "./ledger.js";
import { dollars, notify } from "./notifications.js";

export type FundRequestRow = typeof advertiserFundRequests.$inferSelect;

/**
 * The only way prepaid balance enters the ledger: close the request as
 * approved and move `amountMicro` from `platform:cash` into
 * `advertiser:{id}`, in the caller's transaction.
 *
 * The status guard makes it idempotent: a second call (a double click, a
 * Stripe webhook retry) finds no row in an open status and returns null
 * without crediting. The admin path opens only `pending`; the Stripe webhook
 * may also reopen `cancelled`, because a card payment can complete after the
 * advertiser gave up on the page or the session was swept as stale.
 *
 * A card surcharge is never credited: it covers the processor fee.
 */
export async function approveFundRequest(
  tx: LedgerTx,
  id: string,
  opts: {
    receiptReference: string;
    reviewerNotes: string | null;
    from: readonly ("pending" | "cancelled")[];
    memo: string;
    /**
     * The admin path sets this: a card request is credited only by the signed
     * webhook, so a reviewer cannot approve one that may never have been paid.
     */
    excludeCard?: boolean;
  },
): Promise<FundRequestRow | null> {
  const [request] = await tx
    .update(advertiserFundRequests)
    .set({
      status: "approved",
      receiptReference: opts.receiptReference,
      reviewerNotes: opts.reviewerNotes,
      resolvedAt: new Date(),
    })
    .where(
      and(
        eq(advertiserFundRequests.id, id),
        inArray(advertiserFundRequests.status, [...opts.from]),
        opts.excludeCard ? ne(advertiserFundRequests.method, "stripe") : undefined,
      ),
    )
    .returning();
  if (!request) return null;
  await postTransfer(tx, {
    entryType: "advertiser_deposit",
    from: ACCOUNTS.platformCash,
    to: ACCOUNTS.advertiser(request.advertiserId),
    amountMicro: request.amountMicro,
    referenceType: "fund_request",
    referenceId: request.id,
    memo: opts.memo,
  });
  await notify(tx, { advertiserId: request.advertiserId }, {
    kind: "funds_credited",
    title: `${dollars(request.amountMicro)} added to your balance`,
    body: `Payment ${request.reference} arrived. Approved campaigns now serve while the balance covers a view.`,
    link: "/advertiser",
  });
  return request;
}
