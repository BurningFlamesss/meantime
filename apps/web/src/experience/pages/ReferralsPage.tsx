import { useState } from "react";
import { Copy, Check, Users, ArrowUpRight, Plus, Gift, Link2 } from "lucide-react";
import { toast as toaster } from "sonner";
import { PageHeader } from "../components/PageHeader";
import { Ring, Segments } from "../components/Meters";
import { useStore, money } from "../store";
import { Protected } from "../Protected";

const VEST_MICROS = 1_000_000; // $1.00 (invariant 15), not the reference's $3.90

export function ReferralsPage() {
  return (
    <Protected>
      <ReferralsBody />
    </Protected>
  );
}

function ReferralsBody() {
  const { state, action } = useStore();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  if (!state) return null;
  const p = state.profile;
  const refs = p.referrals ?? [];

  const origin = window.location.origin;
  const link = `${origin}/r/${p.referral_code}`;
  const qualified = refs.filter((r) => r.verified_mills * 1000 >= VEST_MICROS).length;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toaster.success("Invite link copied.");
    } catch {
      toaster.error("Copy the link from the field below.");
    }
  };

  const act = async (id: string, verb: string) => {
    if (!id) return;
    setBusy(id);
    try {
      await action(`/me/referrals/${id}/${verb}`, undefined, "post");
      if (verb === "claim") {
        toaster.success("Referral bonus credited to your vault.");
      }
    } catch {
      // store surfaces its own toast
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="YOUR CIRCLE / REFERRALS"
        title="Good company. Better meantime."
        description="$1 for every qualifying referral."
      />

      <section className="referral-intro">
        <div className="referral-invite">
          <div className="eyebrow">PASS A LITTLE VALUE ALONG.</div>
          <h2>Better together.</h2>
          <div className="invite-link">
            <Link2 size={16} />
            <input
              readOnly
              value={link}
              aria-label="Your referral link"
              data-testid="referral-link"
            />
            <button
              data-testid="copy-referral-link"
              title="Copy invitation link"
              onClick={copy}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </button>
          </div>
          <span className="referral-terms">
            A referral vests after $1.00 in verified ad revenue. Each qualifying referral can be
            claimed once.
          </span>
        </div>
        <div className="referral-stats">
          <div>
            <Users size={16} />
            <b className="mono" data-testid="referrals-invited">
              {refs.length}
            </b>
            <span>In your circle</span>
          </div>
          <div>
            <Check size={16} />
            <b className="mono" data-testid="referrals-qualified">
              {qualified}
            </b>
            <span>Qualified</span>
          </div>
          <div>
            <Gift size={16} />
            <b className="mono" data-testid="referrals-earned">
              {money(p.referral_earned_mills)}
            </b>
            <span>Earned</span>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>Your circle.</h2>
          <span>MEAN TIME</span>
        </div>
        <div className="referrals-grid">
          {refs.map((r, i) => {
            const ready = r.verified_mills * 1000 >= VEST_MICROS;
            return (
              <article className="referral-card" key={r.id} data-testid={`referral-card-${r.id}`}>
                <div className="referral-card-top">
                  <span className={`referral-avatar avatar-${i % 3}`}>
                    {r.name
                      .split(" ")
                      .map((s) => s[0])
                      .join("")}
                  </span>
                  <div>
                    <h3>{r.name}</h3>
                    <span>{r.sample ? "Sample referral" : "Invited member"}</span>
                  </div>
                  {r.claimed && <Check size={16} className="emerald" />}
                </div>
                <div className="referral-progress">
                  <Ring
                    size={80}
                    value={Math.min(100, (r.verified_mills * 1000) / VEST_MICROS)}
                    color={ready ? "#10b981" : "#22d3ee"}
                  >
                    <span className="mono">
                      {Math.min(100, Math.round((r.verified_mills * 1000) / VEST_MICROS))}%
                    </span>
                  </Ring>
                  <div>
                    <span>Verified revenue</span>
                    <strong className="mono" data-testid={`referral-revenue-${r.id}`}>
                      {money(r.verified_mills)}
                      <small>/ $1.00</small>
                    </strong>
                  </div>
                </div>
                <Segments
                  value={Math.min(100, (r.verified_mills * 1000) / VEST_MICROS)}
                  id={`referral-meter-${r.id}`}
                />
                {r.claimed ? (
                  <button className="button secondary" data-testid={`referral-claimed-${r.id}`} disabled>
                    <Check size={14} />
                    $1 credited
                  </button>
                ) : ready ? (
                  <button
                    className="button primary"
                    disabled={busy === r.id}
                    data-testid={`referral-claim-${r.id}`}
                    onClick={() => act(r.id, "claim")}
                  >
                    Claim $1 credit
                    <ArrowUpRight size={14} />
                  </button>
                ) : r.sample ? (
                  <button
                    className="button secondary"
                    disabled={busy === r.id}
                    data-testid={`referral-simulate-${r.id}`}
                    onClick={() => act(r.id, "activity")}
                  >
                    <Plus size={14} />
                    Simulate activity
                  </button>
                ) : (
                  <span className="referral-awaiting">Awaiting verified views</span>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
