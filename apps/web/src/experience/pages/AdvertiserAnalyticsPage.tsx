import { useState, useMemo, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Download,
  MousePointerClick,
  Eye,
  Wallet,
  Activity,
  FolderOpen,
  Pause,
  Play,
  PenLine,
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { WorldMap } from "../components/WorldMap";
import { Heatmap, Sparkline } from "../components/AnalyticsVisuals";
import { Ring, Segments } from "../components/Meters";
import {
  BID_SLIDER_MAX_CPM_MICRO,
  INTEREST_CATEGORIES,
  VIEW_OUTCOME_COPY,
  minCpiForDuration,
  type CampaignSettingsUpdate,
  type FilteredViewBreakdown,
} from "@meantime/shared";
import { IS_DEV_MODE } from "../../lib/mode";
import { ApiError, apiAsAdvertiser, getAdvertiserToken } from "../../lib/api";
import { RangeStepper } from "../components/RangeStepper";
import { Route as AdvertiserAnalyticsRoute } from "../../routes/advertiser.analytics";
import { NAME_BY_CLUSTER } from "../components/studio/geoNames";

/**
 * Per-campaign analytics from the production advertiser endpoints. The totals
 * mirror GET /advertiser/campaigns/:id/analytics; the variant rows mirror
 * GET /advertiser/campaigns/:id/variants.
 */
interface CampaignAnalytics {
  campaignId: string;
  totals: {
    views: number;
    verifiedViews: number;
    uniqueUsers: number;
    intentionalHovers: number;
    hoverRate: number;
    totalHoverMs: number;
    avgHoverMs: number;
    clicks: number;
    ctr: number;
    avgRetentionMs: number;
    completionRate: number;
    spendMicro: number;
  };
  geo: Array<{
    geoCluster: string;
    uniqueUsers: number;
    views: number;
    verifiedViews: number;
    intentionalHovers: number;
    hoverRate: number;
    totalHoverMs: number;
    clicks: number;
    avgRetentionMs: number;
  }>;
  /** Views that were filtered out and not charged, by public outcome. */
  filtered?: FilteredViewBreakdown;
}

interface VariantStatRow {
  id: string;
  label: string;
  headline: string;
  description: string;
  cta: string;
  views: number;
  verifiedViews: number;
  completionRate: number;
  avgRetentionMs: number;
}

const EXAMPLE_TOPICS = [
  "AI / ML",
  "DevTools",
  "Cloud",
  "Hardware",
  "Science",
  "Finance",
];

/** Example-mode bar heights, matching the reference UI's sample dataset. */
const EXAMPLE_INTEREST = [88, 79, 68, 58, 45, 36];
const EXAMPLE_SPARK = [12, 18, 15, 27, 22, 32, 43, 38, 52, 62, 58, 74];
const EXAMPLE_FILTERED: FilteredViewBreakdown = {
  total: 61,
  byOutcome: [
    { outcome: "too_short", count: 38 },
    { outcome: "no_input", count: 11 },
    { outcome: "under_review", count: 7 },
    { outcome: "duplicate", count: 5 },
  ],
};

/**
 * Views that did not count and were not charged. Outcomes are coarse on
 * purpose: the exact fraud rule that fired is never shown.
 */
function FilteredViews({ data, example }: { data: FilteredViewBreakdown; example: boolean }) {
  return (
    <section className="panel filtered-views" data-testid="filtered-views">
      <div className="panel-header">
        <h2>Filtered, not charged.</h2>
        <span>{example ? "EXAMPLE DATA" : `${data.total.toLocaleString()} VIEWS`}</span>
      </div>
      {data.total === 0 ? (
        <p className="filtered-views-empty">
          No views have been filtered out yet. A view that does not meet the verification rules is never charged,
          and is counted here by reason.
        </p>
      ) : (
        <div className="interest-bars">
          {data.byOutcome.map(({ outcome, count }) => {
            const pct = Math.round((count / data.total) * 100);
            const copy = VIEW_OUTCOME_COPY[outcome];
            return (
              <div key={outcome} data-testid={`filtered-${outcome}`}>
                <div>
                  <span>{copy.label}</span>
                  <span className="mono">{count.toLocaleString()}</span>
                </div>
                <div className="stacked-track">
                  <i style={{ width: `${pct}%` }} />
                  <b style={{ width: `${100 - pct}%` }} />
                </div>
                <small>{copy.advertiser}</small>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function VariantPerformance({
  rows,
}: {
  rows: VariantStatRow[] | null;
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <h2>Every creative. In perspective.</h2>
        <span>{rows ? "RECORDED VIEWS" : "EXAMPLE DATA"}</span>
      </div>
      <div className="variant-comparison">
        {["A", "B", "C"].map((v, i) => {
          const row = rows?.find((r) => r.label === v);
          const n = row ? row.views : [312, 248, 286][i] ?? 0;
          const vr = row ? Math.round(row.completionRate * 100) : 94;
          const ctr = row && n > 0 ? row.verifiedViews / n : 12;
          return (
            <article key={v} data-testid={`variant-comparison-${v}`}>
              <h3>Variant {v}</h3>
              <Ring value={vr} size={73}>
                <span className="mono">
                  {vr}
                  <small>%</small>
                </span>
              </Ring>
              <span className="comparison-label">Verification</span>
              <div className="ctr-value mono">
                {ctr.toFixed(2)}
                <small>% CTR</small>
              </div>
              <Segments value={n / 5} color="#22d3ee" count={12} id={`confidence-${v}`} />
              <span className="confidence-value mono">{n} views</span>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/** GET /advertiser/campaigns row. bigint columns arrive as strings. */
interface AdvertiserCampaignRow {
  id: string;
  name: string;
  targetInterestCategories: string[];
  status: string;
  moderationDecision?: string | null;
  cpiMicro: string | number;
  dailyBudgetMicro: string | number;
  totalBudgetMicro?: string | number | null;
  durationSec: number;
}

// Same daily range as the studio's budget slider, with a finer step so the
// − / + buttons can land on an exact figure.
const DAILY_MIN = 10;
const DAILY_MAX = 1000;
const DAILY_STEP = 5;
const TOTAL_MIN = 10;
const TOTAL_MAX = 10_000;
const TOTAL_STEP = 10;
// The sliders cover the common range; a typed figure may go further.
const DAILY_TYPED_MAX = 100_000;
const TOTAL_TYPED_MAX = 1_000_000;

function microOf(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function money(dollars: number): string {
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Saved settings in dollars, the unit the sliders work in. */
function settingsOf(row: AdvertiserCampaignRow) {
  const total = microOf(row.totalBudgetMicro);
  return {
    cpm: ((microOf(row.cpiMicro) ?? 0) * 1000) / 1_000_000,
    daily: (microOf(row.dailyBudgetMicro) ?? 0) / 1_000_000,
    total: total === null ? null : total / 1_000_000,
  };
}

/** A short, advertiser-facing sentence for a failed call. Never the raw body. */
function controlError(err: unknown, action: "save" | "pause" | "resume", floorCpm: number): string {
  if (!(err instanceof ApiError)) return "Could not reach the server. Check your connection and try again.";
  let code = "";
  try {
    const parsed: unknown = JSON.parse(err.body);
    if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") {
      code = parsed.error;
    }
  } catch {
    // Not JSON: fall through to the status-based copy.
  }
  if (err.status === 401) return "Your advertiser session ended. Sign in again to make changes.";
  if (code === "not_found") return "This campaign no longer exists.";
  if (action !== "save") {
    return err.status === 409
      ? "Only an approved campaign can be paused or resumed."
      : "Could not change the campaign's state. Try again.";
  }
  if (code === "campaign_changed") return "The campaign changed in the studio meanwhile. Reload the page and try again.";
  if (err.status === 400) {
    return `Check the figures: the bid must be at least ${money(floorCpm)} per 1,000 views and every cap above zero.`;
  }
  if (err.status === 409) return "This campaign can't be changed in its current state.";
  return "Could not save the changes. Try again.";
}

/**
 * Bid, budget and run state for one campaign, edited in place. None of these
 * change what the ad says, so they apply at once without another review;
 * copy, link and logo stay in the studio because they go back to review.
 */
function CampaignControls({
  campaign,
  onUpdated,
}: {
  campaign: AdvertiserCampaignRow;
  onUpdated: (row: AdvertiserCampaignRow) => void;
}) {
  const saved = settingsOf(campaign);
  const [cpm, setCpm] = useState(saved.cpm);
  const [daily, setDaily] = useState(saved.daily);
  const [totalOn, setTotalOn] = useState(saved.total !== null);
  const [total, setTotal] = useState(saved.total ?? Math.min(TOTAL_MAX, Math.max(TOTAL_MIN, saved.daily * 7)));
  const [busy, setBusy] = useState<null | "save" | "pause" | "resume">(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A save or a state change returns the stored row: show what the server
  // kept, which may be rounded, rather than what was sent.
  useEffect(() => {
    const next = settingsOf(campaign);
    setCpm(next.cpm);
    setDaily(next.daily);
    setTotalOn(next.total !== null);
    if (next.total !== null) setTotal(next.total);
  }, [campaign]);

  // Same floor and ceiling as the studio's bid slider. A stored value outside
  // the slider's range widens it rather than being clamped on load.
  const floorCpm = (minCpiForDuration(campaign.durationSec || 5) * 1000) / 1_000_000;
  const maxCpm = Math.max(BID_SLIDER_MAX_CPM_MICRO / 1_000_000, saved.cpm);
  const dailyMin = saved.daily > 0 ? Math.min(DAILY_MIN, saved.daily) : DAILY_MIN;
  const dailyMax = Math.max(DAILY_MAX, saved.daily);
  const totalMax = Math.max(TOTAL_MAX, saved.total ?? 0);

  // The API stores the bid per verified view (cpiMicro): a $2.50 CPM is 2_500.
  const cpiMicro = Math.round(cpm * 1000);
  const dailyMicro = Math.round(daily * 1_000_000);
  const totalMicro = totalOn ? Math.round(total * 1_000_000) : null;
  const savedTotalMicro = saved.total === null ? null : Math.round(saved.total * 1_000_000);
  const update: CampaignSettingsUpdate = {};
  if (cpiMicro !== Math.round(saved.cpm * 1000)) update.cpiMicro = cpiMicro;
  if (dailyMicro !== Math.round(saved.daily * 1_000_000)) update.dailyBudgetMicro = dailyMicro;
  if (totalMicro !== savedTotalMicro) update.totalBudgetMicro = totalMicro;
  const dirty = Object.keys(update).length > 0;
  const belowFloor = cpm < floorCpm - 1e-9;

  const runnable =
    (campaign.status === "active" || campaign.status === "paused") &&
    (campaign.moderationDecision === undefined || campaign.moderationDecision === "auto_approved");
  const statusLabel =
    campaign.status === "draft" && campaign.moderationDecision === "needs_review"
      ? "In review"
      : campaign.status === "active"
        ? "Running"
        : campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1);

  const viewsPerDay = cpm > 0 ? Math.floor((daily * 1000) / cpm) : 0;

  const save = async () => {
    if (!dirty || belowFloor) return;
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const row = await apiAsAdvertiser<AdvertiserCampaignRow>(
        `/advertiser/campaigns/${encodeURIComponent(campaign.id)}/settings`,
        { method: "PATCH", json: update },
      );
      onUpdated(row);
      setNotice("Saved. The next ad served uses the new bid and caps.");
    } catch (err) {
      setError(controlError(err, "save", floorCpm));
    } finally {
      setBusy(null);
    }
  };

  const setRunning = async (action: "pause" | "resume") => {
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      const row = await apiAsAdvertiser<AdvertiserCampaignRow>(
        `/advertiser/campaigns/${encodeURIComponent(campaign.id)}/${action}`,
        { method: "POST" },
      );
      onUpdated(row);
      setNotice(action === "pause" ? "Paused. No new views are served or charged." : "Resumed.");
    } catch (err) {
      setError(controlError(err, action, floorCpm));
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    setCpm(saved.cpm);
    setDaily(saved.daily);
    setTotalOn(saved.total !== null);
    if (saved.total !== null) setTotal(saved.total);
    setError(null);
    setNotice(null);
  };

  return (
    <section className="campaign-controls" aria-label="Campaign settings" data-testid="analytics-controls">
      <header className="campaign-controls-head">
        <span className="eyebrow mono">QUICK EDIT</span>
        <span
          className={`campaign-controls-status mono ${campaign.status}`}
          data-testid="analytics-campaign-status"
        >
          <i aria-hidden="true" />
          {statusLabel}
        </span>
        <div className="campaign-controls-actions">
          {runnable ? (
            <button
              type="button"
              className="button secondary small"
              data-testid={campaign.status === "active" ? "analytics-pause" : "analytics-resume"}
              disabled={busy !== null}
              onClick={() => void setRunning(campaign.status === "active" ? "pause" : "resume")}
            >
              {campaign.status === "active" ? <Pause size={13} /> : <Play size={13} />}
              {busy === "pause" ? "Pausing…" : busy === "resume" ? "Resuming…" : campaign.status === "active" ? "Pause" : "Resume"}
            </button>
          ) : null}
          <Link
            to="/advertiser"
            search={{ campaign: campaign.id }}
            className="button text-button small"
            data-testid="analytics-edit-creatives"
          >
            <PenLine size={13} />
            Edit creatives
          </Link>
        </div>
      </header>

      <div className="campaign-controls-grid">
        <div className="campaign-control">
          <div className="campaign-control-label">
            <span>Bid</span>
            <b className="mono" data-testid="analytics-bid-value">
              {money(cpm)}
              <small> / 1,000 views</small>
            </b>
          </div>
          <RangeStepper
            value={cpm}
            min={floorCpm}
            max={maxCpm}
            step={0.1}
            unit="dollar"
            exact={{ prefix: "$", precision: 0.01 }}
            onChange={setCpm}
            disabled={busy !== null}
            aria-label="Bid per 1,000 verified views"
            data-testid="analytics-bid-slider"
          />
          <div className="range-ends mono">
            <span data-testid="analytics-bid-floor">Floor {money(floorCpm)}</span>
            <span>{money(maxCpm)}</span>
          </div>
        </div>

        <div className="campaign-control">
          <div className="campaign-control-label">
            <span>Daily cap</span>
            <b className="mono" data-testid="analytics-daily-value">
              {money(daily)}
            </b>
          </div>
          <RangeStepper
            value={daily}
            min={dailyMin}
            max={dailyMax}
            step={DAILY_STEP}
            unit="dollar"
            exact={{ prefix: "$", precision: 1, min: 1, max: DAILY_TYPED_MAX }}
            onChange={setDaily}
            disabled={busy !== null}
            aria-label="Daily cap"
            data-testid="analytics-daily-slider"
          />
          <div className="range-ends mono">
            <span>≈ {viewsPerDay.toLocaleString("en-US")} views a day at most</span>
          </div>
        </div>

        <div className="campaign-control">
          <div className="campaign-control-label">
            <label className="campaign-control-toggle">
              <input
                type="checkbox"
                checked={totalOn}
                disabled={busy !== null}
                onChange={(e) => setTotalOn(e.target.checked)}
                data-testid="analytics-total-toggle"
              />
              <span>Total cap</span>
            </label>
            <b className="mono" data-testid="analytics-total-value">
              {totalOn ? money(total) : "No cap"}
            </b>
          </div>
          <RangeStepper
            value={total}
            min={TOTAL_MIN}
            max={totalMax}
            step={TOTAL_STEP}
            unit="dollar"
            exact={{ prefix: "$", precision: 1, min: 1, max: TOTAL_TYPED_MAX }}
            onChange={setTotal}
            disabled={!totalOn || busy !== null}
            aria-label="Total cap"
            data-testid="analytics-total-slider"
          />
          <div className="range-ends mono">
            <span>{totalOn ? "Stops once spend reaches the cap" : "Runs until you pause it"}</span>
          </div>
        </div>
      </div>

      <footer className="campaign-controls-foot">
        <p className="campaign-controls-note">
          Bid and budget changes apply to the next ad served, with no new review. Changing copy, the link or the logo
          sends the campaign back to review, so that happens in the studio.
        </p>
        <div className="campaign-controls-save">
          {error || belowFloor ? (
            <span className="campaign-controls-error" role="alert" data-testid="analytics-controls-error">
              {error ?? `Raise the bid to at least ${money(floorCpm)} per 1,000 views for a ${campaign.durationSec || 5}s view.`}
            </span>
          ) : notice ? (
            <span className="campaign-controls-notice" role="status" data-testid="analytics-controls-notice">
              {notice}
            </span>
          ) : null}
          {dirty ? (
            <button type="button" className="button text-button small" onClick={reset} disabled={busy !== null}>
              Reset
            </button>
          ) : null}
          <button
            type="button"
            className="button primary small"
            data-testid="analytics-save-settings"
            disabled={!dirty || belowFloor || busy !== null}
            onClick={() => void save()}
          >
            {busy === "save" ? "Saving…" : "Save changes"}
          </button>
        </div>
      </footer>
    </section>
  );
}

/** The campaign last looked at here, so a return visit opens on it. Only an id. */
const LAST_CAMPAIGN_KEY = "mt_analytics_campaign";

function lastCampaign(): string | null {
  try {
    return localStorage.getItem(LAST_CAMPAIGN_KEY);
  } catch {
    return null;
  }
}

function rememberCampaign(id: string): void {
  try {
    if (id && id !== "example") localStorage.setItem(LAST_CAMPAIGN_KEY, id);
  } catch {
    // Storage blocked: the page opens on the first campaign instead.
  }
}

function interestLabel(id: string): string {
  return INTEREST_CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

export function AdvertiserAnalyticsPage() {
  const search = AdvertiserAnalyticsRoute.useSearch();
  // The example dataset is a development aid; production shows only the
  // advertiser's own recorded campaigns.
  const [campaigns, setCampaigns] = useState<AdvertiserCampaignRow[] | null>(null);
  const [campaignId, setCampaignId] = useState<string>(
    search.campaign ?? (IS_DEV_MODE ? "example" : ""),
  );

  useEffect(() => {
    if (!getAdvertiserToken()) {
      setCampaigns([]);
      return;
    }
    let cancelled = false;
    apiAsAdvertiser<AdvertiserCampaignRow[]>("/advertiser/campaigns")
      .then((rows) => {
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        setCampaigns(list);
        // A ?campaign= link wins; otherwise reopen the last one, if it is still in this account.
        const last = search.campaign ? null : lastCampaign();
        const known = last !== null && list.some((row) => row.id === last);
        setCampaignId((current) => (known && last ? last : current || list[0]?.id || ""));
      })
      .catch(() => {
        if (!cancelled) setCampaigns([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => rememberCampaign(campaignId), [campaignId]);
  const [region, setRegion] = useState<string | null>(null);
  const [period, setPeriod] = useState("7");
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [variantRows, setVariantRows] = useState<VariantStatRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const campaign = campaigns?.find((c) => c.id === campaignId) ?? null;
  const example = IS_DEV_MODE && campaignId === "example";
  const noCampaign = !example && !campaignId;
  const factor = period === "30" ? 4 : 1;

  // Recorded mode reads the advertiser-scoped analytics endpoints. The
  // example dataset stays fully local so the page renders signed out.
  useEffect(() => {
    if (example || !campaignId || !getAdvertiserToken()) return;
    let cancelled = false;
    setAnalytics(null);
    setVariantRows(null);
    setLoadFailed(false);
    Promise.all([
      apiAsAdvertiser<CampaignAnalytics>(`/advertiser/campaigns/${campaignId}/analytics`),
      apiAsAdvertiser<VariantStatRow[]>(`/advertiser/campaigns/${campaignId}/variants`)
        .then((rows) => (Array.isArray(rows) ? rows : []))
        .catch(() => []),
    ])
      .then(([data, variants]) => {
        if (cancelled) return;
        setAnalytics(data);
        setVariantRows(variants);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, example]);

  // Clusters are coarse; the map is keyed by country name, so each cluster
  // credits its representative country (see geoNames.ts).
  const countryActivity = useMemo(() => {
    if (example || !analytics) return undefined;
    const out: Record<string, { views: number; clicks: number }> = {};
    for (const g of analytics.geo) {
      const name = NAME_BY_CLUSTER[g.geoCluster];
      if (!name) continue;
      const c = out[name] ?? { views: 0, clicks: 0 };
      c.views += g.verifiedViews;
      c.clicks += g.clicks;
      out[name] = c;
    }
    return out;
  }, [analytics, example]);

  const totals = analytics?.totals ?? null;
  const verified = totals ? totals.verifiedViews : 0;
  const impressions = totals ? totals.views : 0;
  const clicks = totals ? totals.clicks : 0;
  const spendMicro = totals ? totals.spendMicro : 0;
  const completion = totals ? totals.completionRate : 0;
  // Bids are quoted per 1,000 verified views, so report spend the same way.
  const effectiveCpm =
    verified > 0 ? `Effective CPM $${((spendMicro / verified) * 1000 / 1_000_000).toFixed(2)}` : undefined;

  const metrics = ([
    ["Verified views", verified.toLocaleString(), Eye, "#10b981"],
    [
      "Click-through rate",
      `${(impressions ? (clicks / impressions) * 100 : 0).toFixed(2)}%`,
      MousePointerClick,
      "#22d3ee",
    ],
    ["Ad spend", `$${(spendMicro / 1_000_000).toFixed(2)}`, Wallet, "#fbbf24", effectiveCpm],
    [
      "Verification rate",
      `${(completion * 100).toFixed(1)}%`,
      Activity,
      "#10b981",
    ],
  ] as [string, string, typeof Eye, string, string?][]).map(([label, value, Icon, color, foot]) => ({
    label,
    value,
    Icon,
    color,
    foot,
  }));

  const download = () => {
    const rows = example
      ? []
      : Object.entries(countryActivity ?? {}).map(
          ([name, c]) => `"${name}",${c.views},${c.clicks}`,
        );
    const url = URL.createObjectURL(
      new Blob(
        [
          "Country,Verified views,Clicks\n" +
            rows.join("\n") +
            (rows.length ? "\n" : ""),
        ],
        { type: "text/csv" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "meantime-campaign-analytics.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const targetedTopics = (campaign?.targetInterestCategories ?? []).map(interestLabel);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="ADVERTISER / CAMPAIGN INSIGHTS"
        title={campaign ? campaign.name : "Attention. Not just impressions."}
      >
        <Link to="/advertiser" className="button secondary" data-testid="analytics-back">
          <ArrowLeft size={14} />
          Studio
        </Link>
        <>
          <select
            data-testid="advertiser-period"
            className="select-control"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            aria-label="Analytics period"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>
          <button className="button secondary" onClick={download} data-testid="export-analytics">
            <Download size={14} />
            Export
          </button>
        </>
      </PageHeader>

      <div className="campaign-analytics-picker">
        <FolderOpen size={16} />
        <select
          data-testid="analytics-campaign-select"
          aria-label="Campaign analytics"
          value={campaignId}
          onChange={(e) => {
            setCampaignId(e.target.value);
            setRegion(null);
          }}
        >
          {IS_DEV_MODE ? <option value="example">Example campaign · dev</option> : null}
          {!IS_DEV_MODE && !campaignId ? <option value="">No campaigns yet</option> : null}
          {(campaigns ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <span data-testid="analytics-data-source">
          {example
            ? "Illustrative dataset · dev mode"
            : noCampaign
              ? campaigns === null
                ? "Loading campaigns…"
                : "Create a campaign in the studio to see analytics"
              : totals
              ? "Recorded campaign analytics"
              : loadFailed
                ? "Advertiser session required"
                : "Loading recorded analytics…"}
        </span>
      </div>

      {campaign && !example ? (
        <CampaignControls
          key={campaign.id}
          campaign={campaign}
          onUpdated={(row) =>
            setCampaigns((list) => list?.map((c) => (c.id === row.id ? { ...c, ...row } : c)) ?? null)
          }
        />
      ) : !example && !noCampaign && campaigns === null ? (
        <section className="campaign-controls loading" aria-busy="true" data-testid="analytics-controls-loading">
          <span className="eyebrow mono">QUICK EDIT</span>
          <span className="mono">—</span>
        </section>
      ) : null}

      <div className="kpi-grid">
        {metrics.map(({ label, value, Icon, color, foot }, i) => (
          <article className="kpi-card" key={label}>
            <div className="kpi-top">
              <span>{label}</span>
              <Icon size={14} />
            </div>
            <div className="kpi-value mono" data-testid={`ad-analytics-kpi-${i}`}>
              {value}
            </div>
            <div className="kpi-foot">
              {example ? "Sample analytics" : (foot ?? "Campaign-specific activity")}
            </div>
            {example && (
              <div className="kpi-chart">
                <Sparkline color={color} id={`ad-spark-${i}`} values={EXAMPLE_SPARK} />
              </div>
            )}
          </article>
        ))}
      </div>

      {noCampaign && campaigns !== null && (
        <div className="campaign-analytics-empty" data-testid="campaign-analytics-empty">
          <Activity size={19} />
          <span>
            {getAdvertiserToken()
              ? "No campaigns yet. Launch one and its recorded analytics appear here."
              : "Sign in to the Advertiser Studio to see your campaign analytics."}
          </span>
          <Link to="/advertiser" data-testid="analytics-run-preview">
            Open studio ↗
          </Link>
        </div>
      )}

      {!example && !noCampaign && !totals && !loadFailed && (
        <div className="campaign-analytics-empty" data-testid="campaign-analytics-empty">
          <Activity size={19} />
          <span>Loading recorded analytics for this campaign…</span>
        </div>
      )}

      {!example && !noCampaign && loadFailed && (
        <div className="campaign-analytics-empty" data-testid="campaign-analytics-empty">
          <Activity size={19} />
          <span>No analytics yet — sign in from the studio with advertiser credentials.</span>
          <Link to="/advertiser" data-testid="analytics-run-preview">
            Open studio ↗
          </Link>
        </div>
      )}

      <section className="panel advertiser-world-section">
        <div className="panel-header">
          <h2 data-testid="advertiser-region-title">
            {region || "Every pixel. A little more perspective."}
          </h2>
          <span>
            {example ? "SAMPLE GEOGRAPHIC ATTENTION" : "CLUSTER-LEVEL CAMPAIGN ACTIVITY"}
          </span>
        </div>
        <WorldMap
          id="ad-world"
          filter={region}
          onFilter={setRegion}
          period={factor}
          countryActivity={countryActivity}
        />
      </section>

      <div className="advertiser-secondary-grid">
        <section className="panel">
          <div className="panel-header">
            <h2>The interest advantage.</h2>
            <span>{example ? "EXAMPLE VERIFIED VIEWS" : "TARGETED TOPICS"}</span>
          </div>
          {!example ? (
            <div className="interest-controls" data-testid="targeted-topics">
              {targetedTopics.length ? (
                targetedTopics.map((name) => (
                  <span key={name} className="interest-chip selected">
                    {name}
                  </span>
                ))
              ) : (
                <span className="muted text-xs">
                  {campaign ? "Broad reach · no topic targeting." : "Pick a campaign to see its targeting."}
                </span>
              )}
            </div>
          ) : null}
          <div className="interest-bars" hidden={!example}>
            {(example ? EXAMPLE_TOPICS : []).map((name, i) => {
              const count = EXAMPLE_INTEREST[i] ?? 0;
              const pct = count;
              return (
                <div key={name}>
                  <div>
                    <span>{name}</span>
                    <span className="mono">{count}</span>
                  </div>
                  <div className="stacked-track" data-testid={`interest-bar-${name}`}>
                    <i style={{ width: `${pct}%` }} />
                    <b style={{ width: `${100 - pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <VariantPerformance rows={example ? null : variantRows} />
      </div>

      {example ? (
        <FilteredViews data={EXAMPLE_FILTERED} example />
      ) : analytics?.filtered ? (
        <FilteredViews data={analytics.filtered} example={false} />
      ) : null}

      {example && (
        <section className="panel temporal-panel">
          <div className="panel-header">
            <h2>The hours that work.</h2>
            <span>Example views · UTC</span>
          </div>
          <Heatmap id="ad-hours" variant={period === "7" ? 1 : 2} />
        </section>
      )}
    </div>
  );
}
