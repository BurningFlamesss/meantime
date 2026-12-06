import { notifications } from "@meantime/shared/db";
import type { NotificationKind } from "@meantime/shared";
import type { Db } from "@meantime/shared/db";
import type { LedgerTx } from "./ledger.js";

/**
 * In-app inbox in place of transactional email: status changes (money in,
 * campaign approved, payout paid…) land here and the web navbar shows an
 * unread count. Email stays for account security only (verification,
 * password reset), which keeps the sending bill flat as volume grows.
 *
 * Copy is built from fixed templates and figures the recipient already owns.
 * Never put a shipping address, payout destination, reviewer key or another
 * person's data in a notification: the row is readable by its recipient
 * and kept until their account is deleted.
 */
export type NotificationRecipient = { userId: string } | { advertiserId: string };

export interface NotificationInput {
  kind: NotificationKind;
  title: string;
  body: string;
  /** An in-app path such as `/payouts`; never an external URL. */
  link?: string;
}

export async function notify(
  db: Db | LedgerTx,
  to: NotificationRecipient,
  input: NotificationInput,
): Promise<void> {
  await db.insert(notifications).values({
    userId: "userId" in to ? to.userId : null,
    advertiserId: "advertiserId" in to ? to.advertiserId : null,
    kind: input.kind,
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 400),
    link: input.link && input.link.startsWith("/") ? input.link : null,
  });
}

/** `$12.50` from micro-dollars, for notification copy only. */
export function dollars(micro: bigint): string {
  const cents = micro / 10_000n;
  const whole = cents / 100n;
  const rest = (cents % 100n).toString().padStart(2, "0");
  return `$${whole.toLocaleString("en-US")}.${rest}`;
}
