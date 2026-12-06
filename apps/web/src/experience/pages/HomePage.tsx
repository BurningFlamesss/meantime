import { useEffect, useState } from "react";
import type {
  PublicRewardMilestone,
  PublicRewardsResponse,
} from "@meantime/shared";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Zap,
  Gift,
  Shirt,
  Sticker,
  LayoutDashboard,
  Megaphone,
  ShieldCheck,
  Sparkles,
  BrainCircuit,
  Plus,
} from "lucide-react";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import { ThunderField } from "../components/ThunderField";
import { Ring } from "../components/Meters";
import { RangeStepper } from "../components/RangeStepper";
import { useStore } from "../store";
import { IS_DEV_MODE, adminUrl, docsUrl } from "../../lib/mode";
import { api } from "../../lib/api";

/** Icon for a milestone, chosen from its live name. */
function iconFor(name: string) {
  if (/sticker/i.test(name)) return Sticker;
  if (/shirt|tee/i.test(name)) return Shirt;
  return Gift;
}

/**
 * The first three live reward milestones, so the teaser never advertises a
 * reward or a threshold the reward path doesn't offer. null while loading;
 * an empty list (or a failed load) hides the teaser path.
 */
function useMilestoneTeaser(): PublicRewardMilestone[] | null {
  const [milestones, setMilestones] = useState<PublicRewardMilestone[] | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    api<PublicRewardsResponse>("/public/rewards")
      .then((res) => {
        if (live) setMilestones(res.milestones.slice(0, 3));
      })
      .catch(() => {
        if (live) setMilestones([]);
      });
    return () => {
      live = false;
    };
  }, []);
  return milestones;
}

export function HomePage() {
  // Dollars per 1,000 verified views (CPM); the ledger settles per view.
  const [bid, setBid] = useState(2.5);
  const milestones = useMilestoneTeaser();
  const [active, setActive] = useState(false);
  const { signedIn } = useStore();
  return (
    <div className="landing">
      <section className="hero workflow-hero">
        <div className="hero-heading">
          <div className="hero-eyebrow" data-testid="hero-eyebrow">
            <span className="tiny-line" /> MAKE THE IN-BETWEEN COUNT{" "}
            <span className="tiny-line" />
          </div>
          <h1 data-testid="hero-title">
            Your AI thinks.
            <br />
            <span>Your time earns.</span>
          </h1>
          <p data-testid="hero-description">
            Send a prompt. Meet a useful ad. Watch your waiting time turn into
            value.
          </p>
          <div className="hero-actions">
            {signedIn ? (
              <Link
                to="/dashboard"
                className="button primary"
                data-testid="hero-start-earning"
              >
                Open your dashboard <ArrowUpRight size={16} />
              </Link>
            ) : (
              <Link
                to="/sign-up"
                className="button primary"
                data-testid="hero-start-earning"
              >
                Make time count <ArrowUpRight size={16} />
              </Link>
            )}
            <Link
              to="/advertiser"
              className="button text-button"
              data-testid="hero-for-advertisers"
            >
              I'm an advertiser <ArrowRight size={15} />
            </Link>
          </div>
          <div className="hero-thunder">
            <ThunderField running={active} />
          </div>
        </div>
        <div className="hero-chat-demo" id="the-charge">
          <div className="demo-context-line">
            <span>
              <BrainCircuit size={12} />
              THE EVERYDAY WORKFLOW
            </span>
          </div>
          <ChatWorkspace id="hero" compact onActivity={setActive} />
        </div>
        <div className="platforms-strip">
          <span>WHILE THEY THINK</span>
          <div>
            <BrainCircuit size={18} />
            ChatGPT
          </div>
          <div>
            <span className="claude-icon">✳</span>Claude
          </div>
          <div>
            <Sparkles size={18} />
            Gemini
          </div>
          <div>
            <span className="deepseek-icon">≈</span>deepseek
          </div>
          <div>
            <span className="grok-icon">𝕏</span>Grok
          </div>
        </div>
      </section>
      <section className="possibilities section-container">
        <div className="section-heading">
          <div>
            <span className="eyebrow">NOT DEAD TIME. YOUR TIME.</span>
            <h2 data-testid="possibilities-title">
              Small moments. Real upside.
            </h2>
          </div>
        </div>
        <div className="proof-grid">
          <article className="proof-card split-proof">
            <div className="proof-top">
              <span className="proof-number mono">01 / FAIR BY DESIGN</span>
              <Zap size={17} />
            </div>
            <h3>
              More of the value.
              <br />
              Back to you.
            </h3>
            <div className="split-visual">
              <Ring value={55} size={104}>
                <span className="mono split-number">
                  55<small>%</small>
                </span>
              </Ring>
              <div>
                <div className="split-legend">
                  <i />
                  Your share{" "}
                  <b className="mono" data-testid="split-user-share">
                    ${(bid * 0.55).toFixed(3)}
                  </b>
                </div>
                <div className="split-legend platform-legend">
                  <i />
                  Platform{" "}
                  <b className="mono" data-testid="split-platform-share">
                    ${(bid * 0.45).toFixed(3)}
                  </b>
                </div>
              </div>
            </div>
            <div className="slider-label">
              <span>Per 1,000 verified views</span>
              <b className="mono" data-testid="home-bid-value">
                ${bid.toFixed(2)}
              </b>
            </div>
            <RangeStepper
              min={1}
              max={10}
              step={0.5}
              unit="dollar"
              exact={{ prefix: "$", precision: 0.01 }}
              value={bid}
              onChange={setBid}
              data-testid="home-bid-slider"
              aria-label="Bid per 1,000 verified views"
              title="55% goes to your vault. 45% funds the platform, referrals, and rewards."
            />
          </article>
          <article className="proof-card rewards-proof">
            <div className="proof-top">
              <span className="proof-number mono">02 / EARN YOUR STRIPES</span>
              <Gift size={17} />
            </div>
            <h3>
              Good things come
              <br />
              to those who wait.
            </h3>
            {/* No published milestones: drop the path rather than draw an empty one. */}
            {milestones?.length !== 0 && (
              <div className="mini-journey">
                <svg viewBox="0 0 300 80" aria-hidden="true">
                  <path
                    d="M35 45 C75 90 95 0 150 37 S235 90 268 33"
                    fill="none"
                    stroke="var(--journey-line)"
                    strokeWidth="3"
                    strokeDasharray="4 6"
                  />
                </svg>
                {milestones === null
                  ? [0, 1, 2].map((i) => (
                      <span
                        className={`mini-milestone mini-${i}`}
                        key={i}
                        aria-hidden="true"
                      >
                        <span>
                          <Gift size={20} />
                        </span>
                        <b className="mono">—</b>
                        <small>&nbsp;</small>
                      </span>
                    ))
                  : milestones.map((m, i) => {
                      const Icon = iconFor(m.name);
                      return (
                        <Link
                          to="/rewards"
                          className={`mini-milestone mini-${i}`}
                          key={m.id}
                          data-testid={`mini-reward-${m.requiredEarningsMicro}`}
                        >
                          <span>
                            <Icon size={20} />
                          </span>
                          <b className="mono">
                            ${(m.requiredEarningsMicro / 1_000_000).toLocaleString("en-US")}
                          </b>
                          <small>{m.name}</small>
                        </Link>
                      );
                    })}
              </div>
            )}
            <Link
              to="/rewards"
              className="inline-link"
              data-testid="explore-rewards"
            >
              Explore the reward path <ArrowRight size={14} />
            </Link>
          </article>
          <article className="proof-card role-proof">
            <div className="proof-top">
              <span className="proof-number mono">03 / YOUR NEXT MOVE</span>
              <ArrowUpRight size={17} />
            </div>
            <h3>
              Find your side
              <br />
              of the meantime.
            </h3>
            <div className="role-links">
              {signedIn ? (
                <Link to="/dashboard" data-testid="role-dashboard">
                  <LayoutDashboard size={17} />
                  Open your dashboard
                  <ArrowUpRight size={15} />
                </Link>
              ) : (
                <Link to="/sign-up" data-testid="role-dashboard">
                  <LayoutDashboard size={17} />
                  Create your account
                  <ArrowUpRight size={15} />
                </Link>
              )}
              <Link to="/advertiser" data-testid="role-advertiser">
                <Megaphone size={17} />
                Open Advertiser Studio
                <ArrowUpRight size={15} />
              </Link>
              {IS_DEV_MODE ? (
                <a href={adminUrl()} data-testid="role-admin">
                  <ShieldCheck size={17} />
                  Admin console
                  <ArrowUpRight size={15} />
                </a>
              ) : (
                <a href={docsUrl()} data-testid="role-docs">
                  <ShieldCheck size={17} />
                  Read the docs
                  <ArrowUpRight size={15} />
                </a>
              )}
            </div>
          </article>
        </div>
      </section>
      <section className="landing-bottom section-container">
        <div className="eyebrow">
          <Plus size={13} /> LESS SCROLLING. MORE SUBSTANCE.
        </div>
        <Link data-testid="home-insights-link" to="/insights">
          No ad? A bright idea instead.
          <ArrowUpRight size={25} />
        </Link>
      </section>
    </div>
  );
}
