import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, CreditCard, Landmark, Loader2, Plus, QrCode, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { fundPaidSchema } from "@meantime/shared";
import {
  FUNDING,
  cardSurchargeMicro,
  nprMinorForUsdMicro,
  type FundMethod,
  type ManualFundMethod,
} from "@meantime/shared/constants";
import { ApiError, apiAsAdvertiser } from "../../../lib/api";
import { CopyButton } from "../CopyButton";

/** What the form can pick: a manual rail, or a card through Stripe Checkout. */
type Choice = ManualFundMethod | "stripe";

interface FundRequest {
  id: string;
  amountMicro: string;
  surchargeMicro: string;
  method: FundMethod;
  reference: string;
  campaignId: string | null;
  campaignName?: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  payerReference: string | null;
  receiptReference: string | null;
  localAmountMinor: string | null;
  localCurrency: string | null;
  paidReportedAt: string | null;
  requestedAt: string;
  resolvedAt: string | null;
  /** Why a request was rejected or cancelled, as the operator wrote it. */
  reason?: string | null;
}

interface Rails {
  stripe: { feeBps: number; feeFixedCents: number } | null;
  nepalQr: { imageUrl: string; instructions: string | null; paisaPerUsd: number; currency: string } | null;
}

interface FundsResponse {
  balanceMicro: string;
  spentMicro: string;
  requests: FundRequest[];
  instructions: string | null;
  rails: Rails;
}

/**
 * Opens the top-up form for one approved campaign. `nonce` changes on every
 * click so asking twice for the same campaign still reopens the drawer.
 */
export interface PayIntent {
  campaignId: string;
  campaignName: string;
  amountMicro: number;
  nonce: number;
}

const QUICK_PICKS = [50, 100, 250, 1000];

const METHOD_LABEL: Record<FundMethod, string> = {
  stripe: "Card",
  bank_transfer: "Bank transfer",
  wire: "International wire",
  nepal_qr: "Nepal QR",
  other: "Other",
  card: "Card (invoice)",
};

/** Step 2: what each rail asks of the advertiser, and how long the credit takes. */
const METHOD_GUIDE: Record<Choice, { what: string; when: string }> = {
  stripe: {
    what: "Pay on Stripe's secure page. Stripe confirms it to us and the balance is credited automatically.",
    when: "About a minute",
  },
  nepal_qr: {
    what: "Scan our QR with eSewa, Khalti or a bank app and pay the exact rupee amount, with your reference in the remarks.",
    when: "Within 1 business day",
  },
  bank_transfer: {
    what: "Send a transfer from your bank with your reference in the memo. We match it on our statement.",
    when: "Within 1 business day",
  },
  wire: {
    what: "Send an international wire with your reference in the payment details. We match it on our statement.",
    when: "1 to 3 business days",
  },
  other: {
    what: "Arrange payment with the MeanTime team and quote your reference. We credit it once it arrives.",
    when: "On receipt",
  },
};

const METHOD_ICON: Record<Choice, typeof CreditCard> = {
  stripe: CreditCard,
  nepal_qr: QrCode,
  bank_transfer: Landmark,
  wire: Landmark,
  other: Wallet,
};

const STEPS = ["Amount", "How to pay", "Pay", "Status"] as const;

function money(micro: string | number): string {
  const value = Number(micro);
  if (!Number.isFinite(value)) return "—";
  return (value / 1_000_000).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Paisa to whole rupees with South Asian grouping: NPR 1,36,250. */
function rupees(minor: string | bigint | null, currency: string = FUNDING.NEPAL_CURRENCY): string {
  if (minor === null) return "—";
  const value = Number(minor) / 100;
  if (!Number.isFinite(value)) return "—";
  return `${currency} ${value.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Whole dollars for the amount field: `$100.00` would read as a typo. */
function dollarsFor(micro: number): string {
  const clamped = Math.min(FUNDING.MAX_DEPOSIT_MICRO, Math.max(FUNDING.MIN_DEPOSIT_MICRO, micro));
  return String(Math.ceil(clamped / 1_000_000));
}

function failure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your advertiser session ended. Sign in again.";
    if (error.status === 409) {
      if (error.body.includes("payment_in_progress")) return "That card payment already went through. It will be credited shortly.";
      return `You already have ${FUNDING.MAX_PENDING} open requests. Pay or cancel one first.`;
    }
    if (error.status === 404) return "That request or campaign is no longer on your account.";
    if (error.status === 400) return "Check the amount: between $10 and $100,000.";
    if (error.status === 429) return "Too many requests. Try again later.";
    if (error.status === 502) return "The card processor did not answer. Nothing was charged; try again.";
    if (error.status === 503) return "That payment option is not available right now.";
    return `Request failed (${error.status}).`;
  }
  return "Could not reach the API.";
}

/** Where a request stands, in the advertiser's words. */
function stateOf(request: FundRequest): { label: string; tone: string } {
  if (request.status === "approved") return { label: "Credited", tone: "ok" };
  if (request.status === "rejected") return { label: "Not credited", tone: "bad" };
  if (request.status === "cancelled") return { label: "Cancelled", tone: "" };
  if (request.method === "stripe") return { label: "Checkout open", tone: "flag" };
  if (request.paidReportedAt) return { label: "Being checked", tone: "flag" };
  return { label: "Waiting for your payment", tone: "flag" };
}

type StageState = "done" | "current" | "todo" | "failed" | "skipped";
interface Stage {
  title: string;
  detail: string;
  state: StageState;
}

/**
 * Requested → paid → under review → credited, for one request. A card
 * request has no claim or review stage: Stripe's signed webhook credits it.
 */
function stagesFor(request: FundRequest): Stage[] {
  const requested: Stage = { title: "Requested", detail: when(request.requestedAt), state: "done" };
  const amount = money(request.amountMicro);
  const closed = request.status !== "pending";

  if (request.method === "stripe") {
    const paid = request.status === "approved";
    return [
      requested,
      {
        title: "Paid on Stripe",
        detail: paid ? "Card charged" : closed ? "Not paid" : "Finish paying on Stripe's page. Nothing is charged until you do.",
        state: paid ? "done" : closed ? "skipped" : "current",
      },
      finalStage(request, amount, "Stripe confirms the payment and the balance is credited automatically."),
    ];
  }

  const claimed = request.paidReportedAt !== null;
  return [
    requested,
    {
      title: "You paid",
      detail: claimed
        ? `${when(request.paidReportedAt)}${request.payerReference ? ` · transaction ${request.payerReference}` : ""}`
        : closed
          ? "Not reported"
          : "Pay with the reference, then tell us below.",
      state: claimed ? "done" : closed ? "skipped" : "current",
    },
    {
      title: "Under review",
      detail: closed
        ? "Checked against our statement"
        : claimed
          ? "We are matching your payment on our statement, usually within 1 business day."
          : "Starts when the money reaches us.",
      state: closed ? (request.status === "cancelled" ? "skipped" : "done") : claimed ? "current" : "todo",
    },
    finalStage(request, amount, `${amount} is added to your balance and you get a notification.`),
  ];
}

function finalStage(request: FundRequest, amount: string, upcoming: string): Stage {
  if (request.status === "approved") {
    return { title: "Credited", detail: `${amount} added · ${when(request.resolvedAt)}`, state: "done" };
  }
  if (request.status === "rejected") {
    return {
      title: "Not credited",
      detail: request.reason ? `Reason: ${request.reason}` : "We could not match a payment to this reference.",
      state: "failed",
    };
  }
  if (request.status === "cancelled") {
    return { title: "Cancelled", detail: request.reason ?? "Nothing was charged.", state: "skipped" };
  }
  return { title: "Credited", detail: upcoming, state: "todo" };
}

function Timeline({ request }: { request: FundRequest }) {
  return (
    <ol className="funds-timeline" data-testid="funds-timeline">
      {stagesFor(request).map((stage) => (
        <li key={stage.title} className={stage.state}>
          <span className="funds-timeline-dot" aria-hidden="true">
            {stage.state === "done" ? <Check size={10} /> : stage.state === "failed" ? <X size={10} /> : null}
          </span>
          <div>
            <strong>{stage.title}</strong>
            {stage.detail ? <span>{stage.detail}</span> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Advertiser balance for the studio. Nothing in the browser can credit it.
 * A card top-up is paid on Stripe's page and credited by Stripe's signed
 * webhook. A bank, wire or Nepal QR top-up gets a reference to quote, and an
 * operator credits it once the money has arrived. Campaigns can be approved
 * before any money moves; they only serve while the balance covers a view.
 */
export function AdvertiserFunds({
  cpmMicro,
  payFor,
  onBalance,
}: {
  /** The open campaign's CPM, to turn an amount into an estimate of views. */
  cpmMicro?: number;
  payFor?: PayIntent | null;
  onBalance?: (micro: number) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<FundsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [dollars, setDollars] = useState("100");
  const [method, setMethod] = useState<Choice>("bank_transfer");
  const [campaign, setCampaign] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [issuedId, setIssuedId] = useState<string | null>(null);
  // The just-created request, until the list reload carries it.
  const [fresh, setFresh] = useState<FundRequest | null>(null);
  const [payerRef, setPayerRef] = useState("");
  const returnHandled = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await apiAsAdvertiser<FundsResponse>("/advertiser/funds");
      setData(next);
      setError(null);
      onBalance?.(Number(next.balanceMicro));
      return next;
    } catch (err) {
      setError(failure(err));
      return null;
    }
  }, [onBalance]);

  useEffect(() => {
    void load();
  }, [load]);

  // Coming back from Stripe Checkout. The success page proves nothing (the
  // webhook credits), so it only says what happens next and re-reads the
  // balance. A cancelled checkout closes its request so the session cannot be
  // paid later by mistake.
  useEffect(() => {
    if (returnHandled.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("funds");
    if (outcome !== "paid" && outcome !== "cancelled") return;
    returnHandled.current = true;
    const reference = params.get("ref");
    params.delete("funds");
    params.delete("ref");
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    setOpen(true);

    if (outcome === "paid") {
      toast.success("Card payment received. Your balance updates as soon as Stripe confirms it.");
      void (async () => {
        const current = await load();
        const request = current?.requests.find((r) => r.reference === reference && r.method === "stripe");
        if (request) setIssuedId(request.id);
      })();
      const timer = window.setTimeout(() => void load(), 4000);
      return () => window.clearTimeout(timer);
    }
    void (async () => {
      const current = await load();
      const request = current?.requests.find(
        (r) => r.reference === reference && r.method === "stripe" && r.status === "pending",
      );
      if (!request) return;
      try {
        await apiAsAdvertiser(`/advertiser/funds/${request.id}/cancel`, { method: "POST", json: {} });
        toast("Checkout cancelled. Nothing was charged.");
      } catch (err) {
        toast.error(failure(err));
      }
      await load();
    })();
  }, [load]);

  useEffect(() => {
    if (!payFor) return;
    setOpen(true);
    setIssuedId(null);
    setCampaign({ id: payFor.campaignId, name: payFor.campaignName });
    setDollars(dollarsFor(payFor.amountMicro));
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Focus after the drawer renders so the amount is ready to change.
    const timer = window.setTimeout(() => amountInput.current?.focus({ preventScroll: true }), 300);
    return () => window.clearTimeout(timer);
  }, [payFor]);

  const rails = data?.rails ?? { stripe: null, nepalQr: null };
  const choices: Choice[] = [
    ...(rails.stripe ? (["stripe"] as const) : []),
    ...FUNDING.METHODS.filter((m) => m !== "nepal_qr" || rails.nepalQr !== null),
  ];
  // The first load decides the default: card when the deployment takes cards.
  useEffect(() => {
    if (data?.rails.stripe) setMethod((current) => (current === "bank_transfer" ? "stripe" : current));
  }, [data?.rails.stripe]);
  const choice: Choice = choices.includes(method) ? method : "bank_transfer";

  const amountMicro = Math.round(Number(dollars) * 100) * 10_000;
  const amountValid =
    dollars !== "" &&
    Number.isFinite(amountMicro) &&
    amountMicro >= FUNDING.MIN_DEPOSIT_MICRO &&
    amountMicro <= FUNDING.MAX_DEPOSIT_MICRO;
  const viewsFor = (micro: number) =>
    cpmMicro && cpmMicro > 0 ? Math.floor((micro * 1000) / cpmMicro) : null;
  const estimatedViews = amountValid ? viewsFor(amountMicro) : null;
  const surcharge =
    choice === "stripe" && rails.stripe && amountValid
      ? cardSurchargeMicro(amountMicro, rails.stripe.feeBps, rails.stripe.feeFixedCents)
      : 0;
  const localPreview =
    choice === "nepal_qr" && rails.nepalQr && amountValid
      ? nprMinorForUsdMicro(amountMicro, rails.nepalQr.paisaPerUsd)
      : null;

  const issued =
    issuedId === null
      ? null
      : (data?.requests.find((r) => r.id === issuedId) ?? (fresh?.id === issuedId ? fresh : null));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!amountValid || busy) return;
    setBusy(true);
    try {
      if (choice === "stripe") {
        const session = await apiAsAdvertiser<{ id: string; reference: string; url: string }>(
          "/advertiser/funds/checkout",
          { method: "POST", json: { amountMicro, campaignId: campaign?.id } },
        );
        // Stripe's hosted page. The tab comes back to /advertiser?funds=…
        window.location.assign(session.url);
        return;
      }
      const created = await apiAsAdvertiser<FundRequest & { instructions: string | null }>("/advertiser/funds", {
        method: "POST",
        json: { amountMicro, method: choice, campaignId: campaign?.id },
      });
      setFresh({ ...created, campaignName: campaign?.name ?? null });
      setIssuedId(created.id);
      setPayerRef("");
      await load();
    } catch (err) {
      toast.error(failure(err));
    }
    setBusy(false);
  };

  const cancel = async (id: string) => {
    try {
      await apiAsAdvertiser(`/advertiser/funds/${id}/cancel`, { method: "POST", json: {} });
      toast.success("Request cancelled. Nothing was charged.");
      await load();
    } catch (err) {
      toast.error(failure(err));
      await load();
    }
  };

  const markPaid = async (event: FormEvent) => {
    event.preventDefault();
    if (!issued || busy) return;
    const parsed = fundPaidSchema.safeParse({ payerReference: payerRef });
    if (!parsed.success) {
      toast.error("Paste the transaction ID from your wallet or bank: 4 to 80 letters, digits or - . _ / :");
      return;
    }
    setBusy(true);
    try {
      const updated = await apiAsAdvertiser<FundRequest>(`/advertiser/funds/${issued.id}/paid`, {
        method: "POST",
        json: parsed.data,
      });
      setFresh({ ...updated, campaignName: issued.campaignName ?? null });
      toast.success("Thanks. Your payment is now being checked; we notify you when it is credited.");
      await load();
    } catch (err) {
      toast.error(failure(err));
    }
    setBusy(false);
  };

  const showRequest = (request: FundRequest) => {
    setIssuedId(request.id);
    setPayerRef(request.payerReference ?? "");
    setOpen(true);
  };

  const balance = data ? Number(data.balanceMicro) : null;
  const pending = data?.requests.filter((r) => r.status === "pending") ?? [];
  const resolved = data?.requests.filter((r) => r.status !== "pending") ?? [];
  const sum = (rows: FundRequest[]) => rows.reduce((total, r) => total + Number(r.amountMicro), 0);
  const awaitingYou = pending.filter((r) => r.method === "stripe" || r.paidReportedAt === null);
  const beingChecked = pending.filter((r) => r.method !== "stripe" && r.paidReportedAt !== null);
  const balanceViews = balance !== null ? viewsFor(balance) : null;

  const issuedIsQr = issued?.method === "nepal_qr";
  const issuedNeedsPayment =
    issued !== null && issued.status === "pending" && (issued.method === "stripe" || issued.paidReportedAt === null);
  // 1–2 while filling the form, 3 while the money has to move, 4 after.
  const step = issued === null ? 2 : issuedNeedsPayment ? 3 : 4;

  return (
    <section className="funds-panel" data-testid="advertiser-funds" ref={panel}>
      <div className="funds-strip funds-strip-v2">
        <div className="funds-figure">
          <span>Balance</span>
          <strong className={`mono ${balance === 0 ? "amber" : ""}`} data-testid="advertiser-balance">
            {data ? money(data.balanceMicro) : "—"}
          </strong>
          <small className="funds-figure-note" data-testid="funds-balance-funds">
            {balance === null
              ? " "
              : balance === 0
                ? "Funds nothing yet"
                : balanceViews !== null
                  ? `≈ ${balanceViews.toLocaleString("en-US")} verified views at this CPM`
                  : "Pays for verified views"}
          </small>
        </div>
        <div className="funds-figure">
          <span>Spent on verified views</span>
          <strong className="mono">{data ? money(data.spentMicro) : "—"}</strong>
        </div>
        <div className="funds-figure">
          <span>Waiting for your payment</span>
          <strong className="mono" data-testid="funds-awaiting-you">
            {data ? money(sum(awaitingYou)) : "—"}
          </strong>
        </div>
        <div className="funds-figure">
          <span>Paid, being checked</span>
          <strong className="mono" data-testid="funds-being-checked">
            {data ? money(sum(beingChecked)) : "—"}
          </strong>
        </div>
        <button
          type="button"
          className={`button ${open ? "secondary" : "primary"} small`}
          onClick={() => setOpen((v) => !v)}
          data-testid="funds-toggle"
        >
          {open ? <X size={13} /> : <Plus size={13} />}
          {open ? "Close" : "Add funds"}
        </button>
        <p className="funds-hint funds-strip-hint">
          {balance === 0
            ? "No payment is needed to build a campaign or get it approved. Approved campaigns start serving once the balance covers a view."
            : "Each verified view is paid from this balance. Campaigns pause when it runs out and resume when you top up."}
        </p>
      </div>
      {error ? <div className="admin-error" role="alert">{error}</div> : null}

      {!open && pending.length > 0 ? (
        <div className="funds-open-strip" data-testid="funds-open-strip">
          {pending.map((request) => (
            <button type="button" key={request.id} onClick={() => showRequest(request)}>
              <span className="mono">{request.reference}</span>
              <span className="mono">{money(request.amountMicro)}</span>
              <span className={`admin-badge ${stateOf(request).tone}`}>{stateOf(request).label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {open ? (
        <>
          <ol className="funds-steps" data-testid="funds-steps" aria-label="Top-up steps">
            {STEPS.map((label, index) => {
              const n = index + 1;
              const state = step === 2 ? (n <= 2 ? "current" : "todo") : n < step ? "done" : n === step ? "current" : "todo";
              return (
                <li key={label} className={state} aria-current={state === "current" ? "step" : undefined}>
                  <span className="mono">{state === "done" ? <Check size={11} /> : n}</span>
                  {label}
                </li>
              );
            })}
          </ol>
          <div className="funds-body">
            {issued ? (
              <div className="funds-issued" data-testid="funds-issued">
                <button type="button" className="button text-button small funds-back" onClick={() => setIssuedId(null)}>
                  <ArrowLeft size={13} /> New top-up
                </button>
                <span className="eyebrow">{issued.method === "stripe" ? "CHECKOUT REFERENCE" : "YOUR PAYMENT REFERENCE"}</span>
                <div className="funds-issued-ref">
                  <strong className="mono" data-testid="funds-reference">
                    {issued.reference}
                  </strong>
                  <CopyButton value={issued.reference} label="reference" data-testid="funds-reference-copy" />
                  <span className={`admin-badge ${stateOf(issued).tone}`} data-testid="funds-issued-state">
                    {stateOf(issued).label}
                  </span>
                </div>
                <div className="funds-issued-amount mono">
                  {money(issued.amountMicro)} · {METHOD_LABEL[issued.method]}
                  {issued.campaignName ? ` · for ${issued.campaignName}` : ""}
                </div>

                {issuedNeedsPayment && issued.method !== "stripe" ? (
                  <div className="funds-pay">
                    <span className="funds-step">
                      <span className="mono">3</span>Pay
                    </span>
                    {issuedIsQr && rails.nepalQr ? (
                      <>
                        <div className="funds-qr" data-testid="funds-qr">
                          <img src={rails.nepalQr.imageUrl} alt="Payment QR code" width={176} height={176} />
                          <div>
                            <span className="funds-label">Pay exactly</span>
                            <strong className="mono" data-testid="funds-local-amount">
                              {rupees(issued.localAmountMinor, issued.localCurrency ?? FUNDING.NEPAL_CURRENCY)}
                            </strong>
                            <ol className="funds-do">
                              <li>Scan with eSewa, Khalti or your bank app.</li>
                              <li>
                                Put <strong className="mono">{issued.reference}</strong> in the remarks.
                              </li>
                              <li>Tell us below once it is sent.</li>
                            </ol>
                          </div>
                        </div>
                        {rails.nepalQr.instructions ? (
                          <p className="funds-instructions">{rails.nepalQr.instructions}</p>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <ol className="funds-do">
                          <li>
                            Send <strong className="mono">{money(issued.amountMicro)}</strong> to the account below.
                          </li>
                          <li>
                            Type <strong className="mono">{issued.reference}</strong> into the reference, memo or
                            description field. It is how we know the money is yours.
                          </li>
                          <li>Tell us below once it is sent.</li>
                        </ol>
                        <span className="funds-label">Send the transfer to</span>
                        <p className="funds-instructions">
                          {data?.instructions ??
                            "Payment details have not been configured yet. Contact the MeanTime team before sending money."}
                        </p>
                      </>
                    )}
                    <form className="funds-paid-form" onSubmit={markPaid}>
                      <label className="funds-label" htmlFor="funds-payer-ref">
                        Sent it? Add the transaction ID
                      </label>
                      <div>
                        <input
                          id="funds-payer-ref"
                          className="mono"
                          value={payerRef}
                          onChange={(e) => setPayerRef(e.target.value)}
                          maxLength={80}
                          autoComplete="off"
                          placeholder={issuedIsQr ? "e.g. 0C4F7K2 from eSewa" : "Bank transaction reference"}
                          data-testid="funds-payer-ref"
                        />
                        <button type="submit" className="button primary small" disabled={busy || payerRef.trim() === ""}>
                          {busy ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
                          I've paid
                        </button>
                      </div>
                      <p className="funds-hint">
                        This only tells us to look for it. Your balance is credited once the money shows on our side.
                      </p>
                    </form>
                  </div>
                ) : null}

                {issued.status === "pending" && issued.paidReportedAt && issued.method !== "stripe" ? (
                  <p className="funds-reported" data-testid="funds-reported">
                    <Check size={13} /> You reported this paid
                    {issued.payerReference ? (
                      <>
                        {" "}
                        · transaction <span className="mono">{issued.payerReference}</span>
                      </>
                    ) : null}
                    . We credit it once it shows on our statement.
                  </p>
                ) : null}

                <div className="funds-status">
                  <span className="funds-step">
                    <span className="mono">4</span>Status
                  </span>
                  <Timeline request={issued} />
                  {issued.status === "pending" && issued.campaignName ? (
                    <p className="funds-hint">{issued.campaignName} starts serving the moment this is credited.</p>
                  ) : null}
                  {issued.status === "pending" ? (
                    <button type="button" className="button text-button small" onClick={() => void cancel(issued.id)}>
                      Cancel this request
                    </button>
                  ) : null}
                </div>
              </div>
            ) : (
              <form className="funds-form" onSubmit={submit}>
                {campaign ? (
                  <div className="funds-for" data-testid="funds-for">
                    <span>
                      Puts <strong>{campaign.name}</strong> live once credited
                    </span>
                    <button type="button" className="icon-button" title="Not for a specific campaign" onClick={() => setCampaign(null)}>
                      <X size={13} />
                    </button>
                  </div>
                ) : null}

                <div>
                  <label className="funds-step" htmlFor="funds-amount">
                    <span className="mono">1</span>Amount to add
                  </label>
                  <div className={`funds-amount ${amountValid ? "" : "invalid"}`}>
                    <span aria-hidden="true">$</span>
                    <input
                      id="funds-amount"
                      ref={amountInput}
                      inputMode="decimal"
                      autoComplete="off"
                      value={dollars}
                      onChange={(e) => setDollars(e.target.value.replace(/[^0-9.]/g, ""))}
                      aria-describedby="funds-amount-help"
                      data-testid="funds-amount"
                    />
                    <small>USD</small>
                  </div>
                  <p id="funds-amount-help" className={amountValid ? "funds-hint" : "funds-warn"}>
                    {amountValid
                      ? estimatedViews !== null
                        ? `≈ ${estimatedViews.toLocaleString("en-US")} verified views at your ${money(cpmMicro ?? 0)} CPM.`
                        : "Any amount from $10 to $100,000."
                      : "Type any amount from $10 to $100,000."}
                  </p>
                  <div className="funds-quick">
                    <span>Quick picks</span>
                    {QUICK_PICKS.map((pick) => (
                      <button
                        type="button"
                        key={pick}
                        className={Number(dollars) === pick ? "selected" : ""}
                        onClick={() => setDollars(String(pick))}
                      >
                        ${pick.toLocaleString("en-US")}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="funds-step" id="funds-method-label">
                    <span className="mono">2</span>How you will pay
                  </span>
                  <div className="funds-methods-v2" role="radiogroup" aria-labelledby="funds-method-label" data-testid="funds-methods">
                    {choices.map((m) => {
                      const Icon = METHOD_ICON[m];
                      return (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={choice === m}
                          key={m}
                          className={choice === m ? "selected" : ""}
                          onClick={() => setMethod(m)}
                          data-testid={`funds-method-${m}`}
                        >
                          <span className="funds-method-head">
                            <Icon size={14} />
                            <strong>{METHOD_LABEL[m]}</strong>
                            <span className="mono">{METHOD_GUIDE[m].when}</span>
                          </span>
                          <span className="funds-method-what">{METHOD_GUIDE[m].what}</span>
                        </button>
                      );
                    })}
                  </div>
                  {choice === "stripe" && amountValid ? (
                    <p className="funds-hint funds-total mono" data-testid="funds-card-total">
                      {surcharge > 0
                        ? `${money(amountMicro)} + ${money(surcharge)} card fee = ${money(amountMicro + surcharge)} charged`
                        : `${money(amountMicro)} charged to your card`}
                    </p>
                  ) : null}
                  {localPreview !== null ? (
                    <p className="funds-hint funds-total mono" data-testid="funds-npr-preview">
                      You pay {rupees(localPreview)} by QR, credited as {money(amountMicro)}
                    </p>
                  ) : null}
                </div>

                <button
                  type="submit"
                  className="button primary"
                  disabled={!amountValid || busy}
                  data-testid="funds-submit"
                >
                  {busy ? (
                    <Loader2 size={14} className="spin" />
                  ) : choice === "stripe" ? (
                    <CreditCard size={14} />
                  ) : choice === "nepal_qr" ? (
                    <QrCode size={14} />
                  ) : (
                    <Landmark size={14} />
                  )}
                  {choice === "stripe"
                    ? "Continue to card payment"
                    : choice === "nepal_qr"
                      ? "Show payment QR"
                      : "Get payment reference"}
                </button>
                <p className="funds-hint">
                  {choice === "stripe"
                    ? "Next: Stripe's page takes the card. We never see the number. You come back here to see it credited."
                    : "Next: you get a reference to quote. Nothing is charged here, and you can cancel any time before paying."}
                </p>
              </form>
            )}

            <div className="funds-history">
              {pending.length > 0 ? (
                <div className="funds-group" data-testid="funds-pending">
                  <div className="panel-header">
                    <h2>Open requests.</h2>
                    <span className="funds-label">{pending.length} of {FUNDING.MAX_PENDING}</span>
                  </div>
                  {pending.map((request) => (
                    <div
                      className={`funds-open ${issued?.id === request.id ? "active" : ""}`}
                      key={request.id}
                      data-testid={`funds-row-${request.reference}`}
                    >
                      <div className="funds-open-top">
                        <strong className="mono">{money(request.amountMicro)}</strong>
                        <span className={`admin-badge ${stateOf(request).tone}`}>{stateOf(request).label}</span>
                      </div>
                      <div className="funds-open-ref">
                        <span className="funds-label">Quote</span>
                        <span className="mono">{request.reference}</span>
                        <CopyButton value={request.reference} label="reference" size={12} />
                      </div>
                      <p className="funds-hint">
                        {METHOD_LABEL[request.method]}
                        {request.campaignName ? ` · for ${request.campaignName}` : ""} ·{" "}
                        {request.method === "stripe"
                          ? "credited automatically once Stripe confirms the card payment"
                          : request.paidReportedAt
                            ? "we are matching it on our statement"
                            : request.method === "nepal_qr" && request.localAmountMinor
                              ? `pay ${rupees(request.localAmountMinor, request.localCurrency ?? FUNDING.NEPAL_CURRENCY)} with this reference`
                              : "send the transfer with this reference"}
                      </p>
                      <span className="funds-row-actions">
                        <button type="button" className="button text-button small" onClick={() => showRequest(request)}>
                          {request.method !== "stripe" && !request.paidReportedAt ? "How to pay" : "Status"}
                        </button>
                        <button type="button" className="button text-button small" onClick={() => void cancel(request.id)}>
                          Cancel
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="funds-group">
                <div className="panel-header">
                  <h2>History.</h2>
                  <Wallet size={15} className="muted" />
                </div>
                {data && resolved.length === 0 ? (
                  <p className="funds-hint">{pending.length > 0 ? "Nothing settled yet." : "No top-ups yet."}</p>
                ) : null}
                {resolved.map((request) => (
                  <div className="funds-row" key={request.id} data-testid={`funds-row-${request.reference}`}>
                    <strong className="mono">{money(request.amountMicro)}</strong>
                    <span className="mono" title={request.campaignName ?? undefined}>
                      {request.reference} · {METHOD_LABEL[request.method]}
                      {request.campaignName ? ` · ${request.campaignName}` : ""}
                    </span>
                    <span className={`admin-badge ${stateOf(request).tone}`}>{stateOf(request).label}</span>
                    <button type="button" className="button text-button small" onClick={() => showRequest(request)}>
                      {new Date(request.resolvedAt ?? request.requestedAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}
                    </button>
                    {request.status !== "approved" && request.reason ? (
                      <p className="funds-row-reason" data-testid="funds-row-reason">
                        {request.status === "rejected" ? "Reason: " : ""}
                        {request.reason}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
