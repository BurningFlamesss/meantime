import { useEffect, useState } from "react";
import { Wallet, Landmark, ArrowUpRight, ArrowDownToLine, Check, Download, Settings2, Plus } from "lucide-react";
import { toast as toaster } from "sonner";
import { PageHeader } from "../components/PageHeader";
import { Segments } from "../components/Meters";
import { DestinationSettings } from "../components/DestinationSettings";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";
import { useStore, money } from "../store";
import { Protected } from "../Protected";

export function PayoutsPage() {
  return (
    <Protected>
      <PayoutsBody />
    </Protected>
  );
}

function PayoutsBody() {
  const { state, action } = useStore();
  const balance = state?.profile.balance_mills ?? 0;
  const [amount, setAmount] = useState(balance);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    setAmount(balance);
  }, [balance]);

  if (!state) return null;
  const p = state.profile;

  const payouts = p.transactions.filter((t) => t.kind !== "referral");
  const total = payouts.reduce((sum, t) => sum + t.amount_mills, 0);
  const valid =
    Number.isInteger(amount) && amount >= 5000 && amount <= p.balance_mills;
  const destination = p.payout_destinations?.[p.payout_method];

  const withdraw = async () => {
    setBusy(true);
    try {
      const method = p.payout_method as "paypal" | "wise" | "stripe_connect" | "usdc" | "usdt";
      const dest = p.payout_destinations?.[method];
      let address = "";
      if (method === "paypal") {
        address = dest?.address?.trim() || "";
      } else if (method === "wise") {
        address = dest?.address?.trim() || "";
      } else if (method === "stripe_connect") {
        address = dest?.address?.trim() || "";
      } else if (method === "usdc" || method === "usdt") {
        address = dest?.address?.trim() || "";
      } else {
        // bank rail: compose from bank + last4 if no address
        address = dest ? `${dest.bank ?? ""} ${dest.last4 ?? ""}`.trim() : "";
      }
      if (!address) {
        toaster.error("Add a payout destination before requesting.");
        setBusy(false);
        return;
      }
      await action("/payouts/request", { amountMicro: amount * 1000, method, address }, "post");
      setConfirm(false);
      toaster.success("Payout request submitted. It enters review next.");
    } catch {
      // store surfaces its own toast
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const blob = new Blob(
      [
        "Date,Amount USD,Destination,Status\n" +
          payouts
            .map(
              (t) =>
                `${new Date(t.date).toISOString().slice(0, 10)},${(t.amount_mills / 1000).toFixed(3)},${t.method || "payout"},${t.status}`,
            )
            .join("\n"),
      ],
      { type: "text/csv" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "meantime-payouts.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="YOUR VAULT / PAYOUTS"
        title="Time well spent. Yours to keep."
        description="Real payout requests go through review. No money moves automatically."
      >
        <button
          className="button secondary"
          data-testid="payout-destination-settings"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 size={14} />
          Destination settings
        </button>
      </PageHeader>

      <div className="payout-layout">
        <section className="payout-balance-section">
          <span className="eyebrow">AVAILABLE BALANCE</span>
          <div className="payout-main-balance mono" data-testid="payout-available-balance">
            {money(p.balance_mills, 3)}
          </div>
          <div className="payout-minimum">
            <span>$5.00 minimum</span>
            <span>
              {p.balance_mills >= 5000
                ? "Ready to withdraw"
                : `${money(Math.max(0, 5000 - p.balance_mills))} to go`}
            </span>
          </div>
          <Segments value={Math.min(100, p.balance_mills / 50)} id="payout-readiness" />
          <div className="payout-summary">
            <div>
              <span>Total withdrawn</span>
              <strong className="mono" data-testid="payout-total-withdrawn">
                {money(total)}
              </strong>
            </div>
            <div>
              <span>Referral credits</span>
              <strong className="mono" data-testid="payout-referral-credits">
                {money(p.referral_earned_mills)}
              </strong>
            </div>
          </div>
          <div className="payout-signature">
            <Wallet size={25} />
            <span>Your attention has value.</span>
          </div>
        </section>

        <section className="payout-controls">
          <div className="panel-header">
            <h2>Make it yours.</h2>
            <span>01 / DESTINATION</span>
          </div>
          <div className="payout-destinations">
            {([
              ["wise", "Bank transfer", Landmark],
              ["paypal", "Digital wallet", Wallet],
            ] as const).map(([method, title, Icon]) => {
              const d = p.payout_destinations?.[method];
              return (
                <button
                  key={method}
                  data-testid={`payout-method-${method}`}
                  className={p.payout_method === method ? "selected" : ""}
                  onClick={() =>
                    action("/me/payouts/settings", { method }, "put").catch(() => {})
                  }
                >
                  <Icon size={22} />
                  <span>
                    <strong>{d?.label || title}</strong>
                    <small>
                      {d
                        ? method === "wise"
                          ? `${d.bank ?? ""} · ${d.last4 ?? ""}`
                          : d.address ?? "Demo destination"
                        : "Demo destination"}
                    </small>
                  </span>
                  {p.payout_method === method && <Check size={15} />}
                </button>
              );
            })}
          </div>
          <button
            className="edit-destination-link"
            data-testid="edit-payout-destination"
            onClick={() => setSettingsOpen(true)}
          >
            {destination ? (
              <>
                <Settings2 size={12} />
                {" "}
                Edit destination details
              </>
            ) : (
              <>
                <Plus size={12} />{" "}
                Add destination details
              </>
            )}
          </button>

          <div className="panel-header payout-amount-heading">
            <h2>Your amount</h2>
            <span>02 / TRANSFER</span>
          </div>
          <div className="payout-amount-input">
            <span>$</span>
            <input
              type="number"
              min="5"
              max={p.balance_mills / 1000}
              step="0.001"
              aria-label="Payout amount in dollars"
              data-testid="payout-amount-input"
              value={Number.isFinite(amount) ? amount / 1000 : ""}
              onChange={(e) =>
                setAmount(
                  e.target.value === "" ? NaN : Math.round(Number(e.target.value) * 1000),
                )
              }
            />
            <span>USD</span>
          </div>
          <div className="amount-presets">
            {([
              [5000, "$5"],
              [10000, "$10"],
              [p.balance_mills, "All available"],
            ] as [number, string][]).map(([a, label], i) => (
              <button
                key={i}
                disabled={a > p.balance_mills || a < 5000}
                data-testid={`payout-preset-${i}`}
                className={amount === a ? "selected" : ""}
                onClick={() => setAmount(a)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            className="button primary payout-submit"
            data-testid="request-payout-button"
            disabled={!valid}
            onClick={() => setConfirm(true)}
          >
            Request payout
            <ArrowUpRight size={15} />
          </button>
          <span className="payout-disclaimer">Review required before any funds move</span>
        </section>
      </div>

      <section className="panel payout-history">
        <div className="panel-header">
          <h2>Your payout history.</h2>
          <button
            className="button secondary small"
            onClick={exportCsv}
            data-testid="export-payouts"
            disabled={!payouts.length}
          >
            <Download size={13} />
            Export
          </button>
        </div>
        {!payouts.length ? (
          <div className="empty-state" data-testid="payout-history-empty">
            <ArrowDownToLine size={27} />
            <span>Your first payout starts here.</span>
          </div>
        ) : (
          payouts
            .slice()
            .reverse()
            .map((t) => (
              <div className="payout-history-row" key={t.id} data-testid={`payout-record-${t.id}`}>
                <div className="history-icon">
                  <ArrowUpRight size={17} />
                </div>
                <div>
                  <strong>
                    {t.method === "paypal" ? "Digital wallet" : "Bank transfer"}
                  </strong>
                  <span>
                    {new Date(t.date).toLocaleDateString()} · {t.status}
                  </span>
                </div>
                <span className="payout-completed">
                  <Check size={12} />
                  {t.status === "approved" ? "Completed" : t.status}
                </span>
                <b className="mono">{money(t.amount_mills, 3)}</b>
              </div>
            ))
        )}
      </section>

      <DestinationSettings
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        method={p.payout_method}
      />

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="modal-content" data-testid="payout-confirm-modal">
          <DialogTitle>Ready to make it yours?</DialogTitle>
          <DialogDescription>
            Real payout request. Funds move only after review.
          </DialogDescription>
          <div className="withdraw-amount mono" data-testid="payout-confirm-amount">
            {money(amount, 3)}
          </div>
          <div className="modal-actions">
            <button
              className="button secondary"
              data-testid="payout-cancel"
              onClick={() => setConfirm(false)}
            >
              Cancel
            </button>
            <button
              className="button primary"
              disabled={busy}
              data-testid="payout-confirm-button"
              onClick={withdraw}
            >
              {busy ? "Processing…" : "Confirm payout"}
              <ArrowUpRight size={14} />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
