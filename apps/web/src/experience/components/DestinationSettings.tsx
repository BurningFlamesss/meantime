import { useEffect, useState } from "react";
import { Landmark, Wallet, ShieldCheck, Save, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { isNepalWalletMethod, normalizeNepalWalletId } from "@meantime/shared/constants";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";
import { useStore } from "../store";

/** What each payout rail is called on the payouts page and in history. */
export const PAYOUT_METHOD_LABEL: Record<string, string> = {
  wise: "Bank transfer",
  paypal: "Digital wallet",
  esewa: "eSewa",
  khalti: "Khalti",
};

export function DestinationSettings({
  open,
  onOpenChange,
  method,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  method: string;
}) {
  const { state, action } = useStore();
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    label: "",
    holder: "",
    bank: "",
    last4: "",
    address: "",
  });
  const bank = method === "wise";
  // eSewa and Khalti are keyed by the holder's Nepali mobile number and paid
  // out in rupees by an operator.
  const nepal = isNepalWalletMethod(method);

  useEffect(() => {
    if (!open || !state) return;
    setDraft({
      label: "",
      holder: "",
      bank: "",
      last4: "",
      address: "",
      ...(state.profile.payout_destinations[method] ?? {}),
    });
  }, [open, method, state]);

  const change = (e: React.ChangeEvent<HTMLInputElement>) =>
    setDraft((d) => ({ ...d, [e.target.name]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let address = draft.address;
    if (nepal) {
      const walletId = normalizeNepalWalletId(draft.address);
      if (!walletId) {
        toast.error("Enter the 10-digit mobile number the wallet is registered to.");
        return;
      }
      address = walletId;
    }
    setBusy(true);
    try {
      await action("/me/payouts/destination", { ...draft, address, method }, "put");
      toast.success("Destination saved.");
      onOpenChange(false);
    } catch {
      // The store surfaces the error toast.
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="destination-settings-modal" data-testid="destination-settings">
        <DialogTitle>Your payout destination.</DialogTitle>
        <DialogDescription>
          {bank
            ? "Only the bank name and last four digits are stored. Never enter a full account number."
            : nepal
              ? `Paid in rupees to the ${PAYOUT_METHOD_LABEL[method]} wallet registered to this mobile number.`
              : "Paid in USD to this wallet. Double-check the address before saving."}
        </DialogDescription>
        <form onSubmit={submit}>
          <div className="destination-preview-card">
            {bank ? <Landmark size={23} /> : nepal ? <Smartphone size={23} /> : <Wallet size={23} />}
            <div>
              <span>{draft.label || "Your destination"}</span>
              <strong>{bank ? draft.bank || "Bank transfer" : (PAYOUT_METHOD_LABEL[method] ?? "Digital wallet")}</strong>
            </div>
            <b className="mono">{bank ? `•••• ${draft.last4 || "0000"}` : nepal ? "NPR" : "USD"}</b>
          </div>
          <div className="destination-fields">
            <label className={bank ? undefined : "destination-wide"}>
              Destination name
              <input
                name="label"
                data-testid="destination-label"
                value={draft.label}
                onChange={change}
                minLength={2}
                maxLength={50}
                placeholder="My payout account"
                required
              />
            </label>
            {bank ? (
              <>
                <label>
                  Account holder
                  <input
                    name="holder"
                    data-testid="destination-holder"
                    value={draft.holder}
                    onChange={change}
                    maxLength={80}
                    placeholder="Account holder name"
                    required
                  />
                </label>
                <label>
                  Bank name
                  <input
                    name="bank"
                    data-testid="destination-bank"
                    value={draft.bank}
                    onChange={change}
                    maxLength={80}
                    placeholder="Bank name"
                    required
                  />
                </label>
                <label>
                  Last four digits
                  <input
                    name="last4"
                    data-testid="destination-last4"
                    value={draft.last4}
                    onChange={change}
                    maxLength={4}
                    minLength={4}
                    pattern="[0-9]{4}"
                    inputMode="numeric"
                    placeholder="4242"
                    required
                  />
                </label>
              </>
            ) : nepal ? (
              <label className="destination-wide">
                {PAYOUT_METHOD_LABEL[method]} mobile number
                <input
                  name="address"
                  data-testid="destination-address"
                  value={draft.address}
                  onChange={change}
                  maxLength={20}
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder="98XXXXXXXX"
                  required
                />
              </label>
            ) : (
              <label className="destination-wide">
                Wallet address or email
                <input
                  name="address"
                  data-testid="destination-address"
                  value={draft.address}
                  onChange={change}
                  maxLength={120}
                  placeholder="Your wallet or payout email"
                  required
                />
              </label>
            )}
          </div>
          <div className="destination-security">
            <ShieldCheck size={13} />
            Details are only visible to your account.
          </div>
          <button className="button primary" data-testid="save-destination" disabled={busy} type="submit">
            <Save size={14} />
            {busy ? "Saving…" : "Save destination"}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
