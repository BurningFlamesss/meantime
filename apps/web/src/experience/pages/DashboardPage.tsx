import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ArrowDownToLine,
  Wallet,
  Clock3,
  Users,
  Activity,
  Check,
  RotateCcw,
  X,
  FlaskConical,
  Zap,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { Ring, Segments } from "../components/Meters";
import { Sparkline, Heatmap, InterestRadar, SUGGESTED_INTERESTS } from "../components/AnalyticsVisuals";
import { EarningsTimeline } from "../components/EarningsTimeline";
import { EventLedger } from "../components/EventLedger";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";
import { Protected } from "../Protected";
import { money, useStore } from "../store";
import { IS_DEV_MODE } from "../../lib/mode";

export function DashboardPage() {
  return (
    <Protected>
      <DashboardBody />
    </Protected>
  );
}

function DashboardBody() {
  const { state, action } = useStore();
  const navigate = useNavigate();
  const [withdraw, setWithdraw] = useState(false);
  const [interestMode, setInterestMode] = useState<"Declared" | "Discovered">("Declared");
  const [period, setPeriod] = useState("7");
  if (!state) return null;
  const p = state.profile;

  const interests =
    interestMode === "Declared"
      ? [...new Set([...p.interests, ...SUGGESTED_INTERESTS])]
      : Object.keys(p.discovered);
  const days = state.activity.daily.slice(period === "7" ? -7 : -30);
  const hourly = period === "7" ? state.activity.hourly7 : state.activity.hourly30;
  // Running total, so the sparkline reads as a balance building up.
  let running = 0;
  const cumulative = days.map((d) => (running += d.earnedMicro));
  const activeDays = days.filter((d) => d.views > 0).length;
  const milestones = state.rewards.milestones;
  const nextMilestone = milestones.find((m) => m.remainingMicro > 0) ?? milestones[milestones.length - 1];
  const earnedMicro = state.rewards.earnedMicro;
  const rewardPct = nextMilestone
    ? Math.min(100, (earnedMicro / Math.max(1, nextMilestone.requiredEarningsMicro)) * 100)
    : 0;

  return (
    <div className="page-container">
      <PageHeader eyebrow="YOUR TIME, WELL SPENT" title="A little ahead. Every day." description="Your MeanTime overview.">
        {IS_DEV_MODE ? (
          <span className="sample-label" data-testid="dashboard-sample-label">
            <FlaskConical size={12} />
            Dev mode
          </span>
        ) : null}
        <select
          data-testid="dashboard-period"
          className="select-control"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="Analytics period"
        >
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
      </PageHeader>
      <div className="kpi-grid">
        <article className="kpi-card">
          <div className="kpi-top">
            <span title="55% share of verified 5-second views">Earnings balance</span>
            <Wallet size={14} />
          </div>
          <div className="kpi-value mono" data-testid="earnings-balance">{money(p.balance_mills)}</div>
          <div className="kpi-foot">
            <ArrowUpRight size={12} className="emerald" />
            <span className="emerald">Ledger</span> available to withdraw
          </div>
          <div className="kpi-chart">
            <Sparkline id="earnings-sparkline" values={cumulative} />
          </div>
        </article>
        <article className="kpi-card">
          <div className="kpi-top">
            <span>Time reclaimed</span>
            <Clock3 size={14} />
          </div>
          <div className="kpi-value mono" data-testid="time-reclaimed">
            {Math.floor(p.seconds / 3600)}
            <small>h</small> {Math.floor((p.seconds % 3600) / 60)}
            <small>m</small>
          </div>
          <div className="kpi-foot">A little more living.</div>
          <div className="kpi-ring">
            <Ring
              value={days.length ? (activeDays / days.length) * 100 : 0}
              size={64}
              color="#22d3ee"
              label={`Active on ${activeDays} of the last ${days.length} days`}
            />
          </div>
        </article>
        <article className="kpi-card">
          <div className="kpi-top">
            <span>Payout runway</span>
          </div>
          <button
            className="button small secondary kpi-withdraw"
            data-testid="withdraw-button"
            onClick={() => setWithdraw(true)}
            disabled={p.balance_mills < 5000}
          >
            Withdraw <ArrowUpRight size={12} />
          </button>
          <div className="kpi-value mono" data-testid="payout-runway">
            {money(p.balance_mills)} <small>/ $5.00</small>
          </div>
          <Segments value={Math.min(100, p.balance_mills / 50)} id="payout-meter" />
          <div className="kpi-foot">{p.balance_mills >= 5000 ? "Ready when you are." : "Your next verified view counts."}</div>
        </article>
        <article className="kpi-card">
          <div className="kpi-top">
            <span>Referral earnings</span>
            <Users size={14} />
          </div>
          <div className="kpi-value mono" data-testid="referral-value">{money(p.referral_earned_mills)}</div>
          <Link className="kpi-foot" data-testid="dashboard-referrals-link" to="/referrals">
            Your circle. More potential.
            <ArrowUpRight size={11} />
          </Link>
          <div className="kpi-ring">
            <Ring
              value={Math.min(
                100,
                (p.referrals.filter((r) => r.verified_mills >= 1000).length / Math.max(1, p.referrals.length)) * 100,
              )}
              size={57}
              color="#fbbf24"
            >
              <Users size={17} className="amber" />
            </Ring>
          </div>
        </article>
      </div>
      <div className="analytics-grid">
        <section className="panel">
          <div className="panel-header">
            <h2>Your time, adding up.</h2>
            <span>Verified earnings · {period === "7" ? "7 days" : "30 days"} · UTC</span>
          </div>
          <EarningsTimeline days={days} />
          <div className="earnings-bottomline">
            <span>
              <i />
              Verified attention
            </span>
            <Link to="/payouts" data-testid="dashboard-payouts-link">
              Your payouts
              <ArrowUpRight size={12} />
            </Link>
          </div>
        </section>
        <section className="panel">
          <div className="panel-header">
            <h2>Your curiosity, mapped.</h2>
            <Activity size={15} className="muted" />
          </div>
          <InterestRadar />
          <div className="interest-tabrow">
            {(["Declared", "Discovered"] as const).map((t) => (
              <button
                key={t}
                data-testid={`interests-tab-${t}`}
                className={interestMode === t ? "selected" : ""}
                onClick={() => setInterestMode(t)}
              >
                {t}
              </button>
            ))}
            <button
              title="Reset discovered interests"
              data-testid="reset-interests"
              onClick={() => action("/me/interests/reset").catch(() => {})}
            >
              <RotateCcw size={12} />
            </button>
          </div>
          <div className="interest-controls">
            {interests.length === 0 ? (
              <span className="muted text-xs" data-testid="no-discovered-interests">A fresh start.</span>
            ) : (
              interests.map((t) => (
                <button
                  key={t}
                  className={`interest-chip ${p.interests.includes(t) && interestMode === "Declared" ? "selected" : ""}`}
                  data-testid={`interest-${t.replaceAll(" ", "-")}`}
                  onClick={() => action("/me/interests/toggle", { topic: t }).catch(() => {})}
                >
                  {t}
                  {p.interests.includes(t) ? <Check size={10} /> : null}
                </button>
              ))
            )}
          </div>
        </section>
        <section className="panel temporal-panel">
          <div className="panel-header">
            <h2>Your rhythm.</h2>
            <span>Verified views · {period === "7" ? "Last 7 days" : "30-day aggregate"}</span>
          </div>
          <Heatmap id="user-activity" values={hourly} />
        </section>
        <section className="panel temporal-panel">
          <div className="panel-header">
            <h2>The next little win.</h2>
            <Link to="/rewards" data-testid="dashboard-rewards-link">
              <ArrowUpRight size={16} className="muted" />
            </Link>
          </div>
          <div className="next-reward">
            <div className="next-reward-icon">
              <Zap size={28} />
            </div>
            <div>
              <span className="eyebrow" data-testid="next-reward-milestone">
                MILESTONE {String(milestones.indexOf(nextMilestone ?? milestones[0]!) + 1).padStart(2, "0")}
              </span>
              <h3>{nextMilestone?.name ?? "Everyday momentum"}</h3>
              <span className="mono muted" data-testid="next-reward-progress">
                {money(earnedMicro / 1000)}
                {nextMilestone ? ` / ${money(nextMilestone.requiredEarningsMicro / 1000)}` : ""} earned
              </span>
            </div>
            <Ring value={rewardPct} size={66}>
              <span className="mono">{Math.floor(rewardPct)}%</span>
            </Ring>
          </div>
          <Segments value={rewardPct} id="next-reward-meter" />
          <div className="platform-summary">
            <div>
              <span>Verified views</span>
              <b className="mono" data-testid="verified-views">{p.views}</b>
            </div>
            <div>
              <span>Rewards claimed</span>
              <b className="mono" data-testid="rewards-claimed">{Object.keys(p.claims).length}</b>
            </div>
            <div>
              <span>Insights read</span>
              <b className="mono" data-testid="insights-read">{p.reads.length}</b>
            </div>
          </div>
        </section>
      </div>
      <EventLedger events={state.events} />
      {p.transactions.length > 0 && (
        <section className="panel transactions">
          <div className="panel-header">
            <h2>Vault activity</h2>
            <span>Ledger</span>
          </div>
          {p.transactions.map((t) => (
            <div key={t.id} className="transaction-row" data-testid={`transaction-${t.id}`}>
              <ArrowDownToLine size={15} />
              <span>{t.kind === "referral" ? "Referral credit" : t.kind === "payout" ? "Payout" : "Task reward"}</span>
              <span className="muted">{new Date(t.date).toLocaleDateString()}</span>
              <b className="mono">
                {t.kind === "referral" || t.kind === "task" ? "+" : "−"}
                {money(t.amount_mills)}
              </b>
            </div>
          ))}
        </section>
      )}
      <Dialog open={withdraw} onOpenChange={setWithdraw}>
        <DialogContent className="modal-content" data-testid="withdraw-modal">
          <DialogTitle data-testid="withdraw-title">A little reward for your time.</DialogTitle>
          <DialogDescription className="sr-only">
            Continue to the payout page to choose a destination and confirm the amount.
          </DialogDescription>
          <Ring value={100} size={110}>
            <Wallet size={32} className="emerald" />
          </Ring>
          <div className="withdraw-amount mono" data-testid="withdraw-amount">{money(p.balance_mills)}</div>
          <p className="modal-note" data-testid="withdraw-simulation-note">
            $5.00 minimum · destination required.
          </p>
          <div className="modal-actions">
            <button className="button secondary" data-testid="withdraw-cancel" onClick={() => setWithdraw(false)}>
              Not now
            </button>
            <button
              className="button primary"
              data-testid="withdraw-confirm"
              onClick={() => {
                setWithdraw(false);
                void navigate({ to: "/payouts" });
              }}
            >
              Review payout
              <ArrowUpRight size={14} />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
