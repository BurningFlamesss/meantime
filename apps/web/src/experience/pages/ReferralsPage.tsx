import { useState } from "react";
import { Copy, Check, Users, Gift, Link2, Clock } from "lucide-react";
import { REFERRED_BONUS_MICRO, REFERRER_BONUS_TIERS_MICRO, STARTER_VEST_EARNINGS_MICRO } from "@meantime/shared";
import { toast as toaster } from "sonner";
import { PageHeader } from "../components/PageHeader";
import { Ring, Segments } from "../components/Meters";
import { useStore, money } from "../store";
import { Protected } from "../Protected";

const VEST_MICROS = STARTER_VEST_EARNINGS_MICRO; // $5.00 (invariant 15)
const usd = (micro: number) => money(micro / 1000);
const TIERS = REFERRER_BONUS_TIERS_MICRO.map(usd);

export function ReferralsPage() {
  return (
    <Protected>
      <ReferralsBody />
    </Protected>
  );
}

function ReferralsBody() {
  const { state } = useStore();
  const [copied, setCopied] = useState(false);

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

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="YOUR CIRCLE / REFERRALS"
        title="Good company. Better meantime."
        description={`Up to ${TIERS[0]} for every friend who reaches ${usd(VEST_MICROS)}.`}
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
            Your first qualifying referral pays {TIERS[0]}, the second {TIERS[1]}, the third {TIERS[2]},
            and every one after that {TIERS[3]}. Your friend gets {usd(REFERRED_BONUS_MICRO)} too. Both
            are paid automatically once they earn {usd(VEST_MICROS)} from verified views.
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
          <span className="mono">{refs.length === 1 ? "1 MEMBER" : `${refs.length} MEMBERS`}</span>
        </div>
        {refs.length === 0 && (
          <p className="referrals-empty" data-testid="referrals-empty">
            No one in your circle yet. Share your link; each person who signs up with it appears here
            with their progress toward the {usd(VEST_MICROS)} vesting mark.
          </p>
        )}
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
                    <span>Verified earnings</span>
                    <strong className="mono" data-testid={`referral-revenue-${r.id}`}>
                      {money(r.verified_mills)}
                      <small>/ {usd(VEST_MICROS)}</small>
                    </strong>
                  </div>
                </div>
                <Segments
                  value={Math.min(100, (r.verified_mills * 1000) / VEST_MICROS)}
                  id={`referral-meter-${r.id}`}
                />
                {r.claimed ? (
                  <span className="referral-awaiting" data-testid={`referral-claimed-${r.id}`}>
                    <Check size={14} /> Bonus credited
                  </span>
                ) : ready ? (
                  // Paid in the settlement that crossed the mark; this shows only
                  // while the platform's share of their spend catches up.
                  <span className="referral-awaiting" data-testid={`referral-vesting-${r.id}`}>
                    <Clock size={14} /> Paying out with their next verified view
                  </span>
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
