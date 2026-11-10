import { useState } from "react";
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

export function HomePage() {
  const [bid, setBid] = useState(0.02);
  const [active, setActive] = useState(false);
  return (
    <div className="landing">
      <section className="hero workflow-hero">
        <div className="hero-heading">
          <div className="hero-eyebrow" data-testid="hero-eyebrow">
            <span className="tiny-line" /> MAKE THE IN-BETWEEN COUNT <span className="tiny-line" />
          </div>
          <h1 data-testid="hero-title">
            Your AI thinks.
            <br />
            <span>Your time earns.</span>
          </h1>
          <p data-testid="hero-description">
            Send a prompt. Meet a useful ad. Watch your waiting time turn into value.
          </p>
          <div className="hero-actions">
            <Link to="/dashboard" className="button primary" data-testid="hero-start-earning">
              Make time count <ArrowUpRight size={16} />
            </Link>
            <Link to="/advertiser" className="button text-button" data-testid="hero-for-advertisers">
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
            <span>Interactive preview</span>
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
            <h2 data-testid="possibilities-title">Small moments. Real upside.</h2>
          </div>
          <span className="section-index mono">01 — 03</span>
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
                  Your share <b className="mono" data-testid="split-user-share">${(bid * 0.55).toFixed(4)}</b>
                </div>
                <div className="split-legend platform-legend">
                  <i />
                  Platform <b className="mono" data-testid="split-platform-share">${(bid * 0.45).toFixed(4)}</b>
                </div>
              </div>
            </div>
            <div className="slider-label">
              <span>Per verified view</span>
              <b className="mono" data-testid="home-bid-value">${bid.toFixed(3)}</b>
            </div>
            <input
              className="range"
              type="range"
              min="0.01"
              max="0.05"
              step="0.001"
              value={bid}
              onChange={(e) => setBid(Number(e.target.value))}
              data-testid="home-bid-slider"
              aria-label="Bid per verified view"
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
            <div className="mini-journey">
              <svg viewBox="0 0 300 80" aria-hidden="true">
                <path
                  d="M35 45 C75 90 95 0 150 37 S235 90 268 33"
                  fill="none"
                  stroke="#2d3d35"
                  strokeWidth="3"
                  strokeDasharray="4 6"
                />
              </svg>
              {(
                [
                  [Sticker, "100", "Stickers"],
                  [Shirt, "500", "Engineer tee"],
                  [Gift, "1,000", "Stealth hoodie"],
                ] as const
              ).map(([Icon, n, label], i) => (
                <Link to="/rewards" className={`mini-milestone mini-${i}`} key={n} data-testid={`mini-reward-${n}`}>
                  <span>
                    <Icon size={20} />
                  </span>
                  <b className="mono">{n}</b>
                  <small>{label}</small>
                </Link>
              ))}
            </div>
            <Link to="/rewards" className="inline-link" data-testid="explore-rewards">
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
              {(
                [
                  ["Launch User Dashboard", "/dashboard", LayoutDashboard],
                  ["Open Advertiser Studio", "/advertiser", Megaphone],
                  ["Admin Console", "/admin", ShieldCheck],
                ] as const
              ).map(([label, path, Icon]) => (
                <Link key={path} to={path} data-testid={`role-${path.slice(1)}`}>
                  <Icon size={17} />
                  {label}
                  <ArrowUpRight size={15} />
                </Link>
              ))}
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
        <span>Daily insights. Always time well spent.</span>
      </section>
    </div>
  );
}
