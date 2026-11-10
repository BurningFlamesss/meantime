import { useMemo, useState } from "react";
import {
  Sticker,
  Zap,
  Shirt,
  Gift,
  Keyboard,
  LockKeyhole,
  ArrowUpRight,
  Check,
  Package,
  Truck,
  MapPin,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "../components/PageHeader";
import { Segments } from "../components/Meters";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
} from "../ui/sheet";
import { Protected } from "../Protected";
import { useStore, money } from "../store";
import { products } from "../content";

const REWARDS = [
  { id: "stickers", name: "Sticker pack", views: 100, Icon: Sticker, reserve: 100 },
  { id: "tee", name: "Engineer tee", views: 500, Icon: Shirt, reserve: 68 },
  { id: "hoodie", name: "Stealth hoodie", views: 1000, Icon: Gift, reserve: 34 },
  { id: "desk", name: "Extended desk mat & keycap", views: 2500, Icon: Keyboard, reserve: 14 },
];

export function RewardsPage() {
  return (
    <Protected>
      <RewardsBody />
    </Protected>
  );
}

function RewardsBody() {
  const { state, action } = useStore();
  const [selected, setSelected] = useState<(typeof REWARDS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const p = state.profile;
  const views = p.views;

  const claim = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await action(`/me/rewards/${selected.id}/claim`, {});
      toast.success("Demo reward claimed. No physical shipment created.");
    } catch {
      // Store surfaces the error.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="SMALL MOMENTS. MILESTONE REWARDS."
        title="You've earned the journey."
        description="Less idle time. More things to make your own."
      >
        <div className="views-counter" data-testid="reward-total-views">
          <Zap size={16} />
          <span className="mono">{views}</span>
          <small>verified views</small>
        </div>
      </PageHeader>

      <div className="rewards-layout physical-rewards">
        <div className="journey">
          <svg
            className="journey-road"
            viewBox="0 0 600 800"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M245 70 C245 160 420 140 420 250 S180 335 180 440 S402 525 402 630"
              stroke="#1b2421"
              strokeWidth="16"
              fill="none"
            />
            <path
              d="M245 70 C245 160 420 140 420 250 S180 335 180 440 S402 525 402 630"
              stroke="#426452"
              strokeWidth="2"
              strokeDasharray="4 9"
              fill="none"
            />
            <path
              d="M245 70 C245 160 420 140 420 250"
              stroke="#10b981"
              strokeWidth="2"
              strokeDasharray="4 9"
              fill="none"
            />
          </svg>
          {REWARDS.map((r, i) => {
            const unlocked = views >= r.views;
            const current =
              !unlocked && (i === 0 || views >= (REWARDS[i - 1]?.views ?? 0));
            const done = !!(p?.claims && p.claims[r.id]);
            return (
              <div
                className={`journey-stop stop-${i} ${unlocked ? "unlocked" : ""} ${current ? "current" : ""}`}
                key={r.id}
              >
                {current && (
                  <span className="you-are-here" data-testid="current-reward-label">
                    YOU ARE HERE ↓
                  </span>
                )}
                <button
                  title={`${r.name} · ${r.views.toLocaleString()} views`}
                  className="journey-node"
                  onClick={() => setSelected(r)}
                  data-testid={`reward-node-${r.id}`}
                >
                  <r.Icon size={29} strokeWidth={1.5} />
                  {done ? (
                    <span className="node-check">
                      <Check size={12} />
                    </span>
                  ) : !unlocked && !current ? (
                    <span className="node-lock">
                      <LockKeyhole size={11} />
                    </span>
                  ) : null}
                </button>
                <div className="journey-node-label">
                  <span className="eyebrow">MILESTONE 0{i + 1}</span>
                  <h2>{r.name}</h2>
                  <span className="mono">
                    {current ? `${views} / ` : ""}
                    {r.views.toLocaleString()} <small>VIEWS</small>
                  </span>
                  {unlocked && (
                    <span className="node-state">
                      {done ? "Claimed" : "Ready to claim"}
                      <ArrowUpRight size={10} />
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          <div className="journey-end mono">MORE GOOD THINGS AHEAD.</div>
        </div>

        <aside className="rewards-showcase">
          <div className="eyebrow">YOUR NEXT MILESTONE / 02</div>
          <div className="showcase-photo">
            <img
              src={products.tee}
              alt="MeanTime heavyweight black engineer tee"
              data-testid="reward-featured-image"
            />
          </div>
          <div className="showcase-caption">
            <span className="eyebrow">MADE FOR THE BUILDERS.</span>
            <h2>The engineer tee.</h2>
            <span>Heavyweight cotton. Quietly unmistakable.</span>
          </div>
          <div className="showcase-progress">
            <span className="mono" data-testid="tee-progress">
              {views}
              <small> / 500 VIEWS</small>
            </span>
            <span className="emerald mono">{Math.max(0, 500 - views)} to go</span>
          </div>
          <Segments value={views / 5} id="tee-progress-meter" />
          <button
            className="button secondary"
            data-testid="tee-preview-button"
            onClick={() => setSelected(REWARDS[1] ?? null)}
          >
            Take a closer look
            <ArrowUpRight size={14} />
          </button>
          <button
            className="desk-set-teaser"
            data-testid="desk-set-preview-button"
            onClick={() => setSelected(REWARDS[3] ?? null)}
          >
            <img
              src={products.desk}
              alt="MeanTime desk mat and artisan keycap"
            />
            <span>
              <small>THE FINAL MILESTONE</small>
              <strong>A desk. Upgraded.</strong>
              <span>
                Desk mat & keycap
                <ArrowUpRight size={13} />
              </span>
            </span>
          </button>
        </aside>
      </div>

      <Sheet
        open={!!selected}
        onOpenChange={(v) => !v && setSelected(null)}
      >
        <SheetContent className="reward-sheet" data-testid="reward-drawer">
          {selected && (
            <>
              <div className="eyebrow" data-testid="reward-drawer-milestone">
                {selected.views.toLocaleString()} VERIFIED VIEWS
              </div>
              <SheetTitle data-testid="reward-drawer-title">
                {selected.name}
              </SheetTitle>
              <SheetDescription className="sr-only">
                MeanTime physical reward and simulated fulfillment.
              </SheetDescription>
              <img
                src={products[selected.id as keyof typeof products] ?? products.desk}
                alt={`MeanTime ${selected.name}`}
                className="reward-product-image"
                data-testid="reward-product-image"
              />
              <div className="panel-header">
                <h2>Unit reserve</h2>
                <span className="mono" data-testid="reward-reserve">
                  {selected.reserve}%
                </span>
              </div>
              <Segments value={selected.reserve} id="reward-reserve-meter" />
              {p.claims[selected.id] && (
                <div className="shipping-stepper" data-testid="shipping-stepper">
                  {(
                    [
                      [Package, "Claimed"],
                      [Truck, "Dispatched"],
                      [MapPin, "Delivered"],
                    ] as const
                  ).map(([Icon, label], i) => {
                    const claim = p.claims[selected.id];
                    const step = claim ? claim.step : 0;
                    return (
                      <div
                        key={label}
                        className={step > i ? "complete" : ""}
                      >
                        <span>
                          <Icon size={18} />
                        </span>
                        <small>{label}</small>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="reward-drawer-action">
                {views < selected.views ? (
                  <button
                    className="button secondary"
                    disabled
                    data-testid="reward-locked-button"
                  >
                    <LockKeyhole size={14} />
                    {selected.views - views} views to unlock
                  </button>
                ) : !p.claims[selected.id] ? (
                  <button
                    className="button primary"
                    disabled={busy}
                    data-testid="reward-claim-button"
                    onClick={claim}
                  >
                    {busy ? "Claiming…" : "Claim reward"}
                    <ArrowUpRight size={15} />
                  </button>
                ) : (p?.claims?.[selected.id]?.step ?? 0) < 3 ? (
                  <button
                    className="button primary"
                    data-testid="reward-advance-button"
                    onClick={() =>
                      selected.id && action(`/me/rewards/${selected.id}/advance`).catch(() => {})
                    }
                  >
                    {p.claims[selected.id]?.step === 1 ? "Simulate dispatch" : "Simulate delivery"}
                    <ArrowUpRight size={14} />
                  </button>
                ) : (
                  <div className="boost-active emerald" data-testid="reward-delivered">
                    <Check size={18} />
                    Demo delivery complete
                  </div>
                )}
                <span data-testid="reward-shipping-notice">
                  Simulation · No address or shipment required
                </span>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
