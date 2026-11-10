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
} from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { WorldMap } from "../components/WorldMap";
import { Heatmap, Sparkline } from "../components/AnalyticsVisuals";
import { Ring, Segments } from "../components/Meters";
import { useStore } from "../store";
import { apiAsAdvertiser, getAdvertiserToken } from "../../lib/api";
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

export function AdvertiserAnalyticsPage() {
  const { state } = useStore();
  const search = AdvertiserAnalyticsRoute.useSearch();
  const campaigns = state?.campaigns ?? [];
  const [campaignId, setCampaignId] = useState<string>(
    search.campaign ?? "example",
  );
  const [region, setRegion] = useState<string | null>(null);
  const [period, setPeriod] = useState("7");
  const [analytics, setAnalytics] = useState<CampaignAnalytics | null>(null);
  const [variantRows, setVariantRows] = useState<VariantStatRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const example = campaignId === "example";
  const factor = period === "30" ? 4 : 1;

  // Recorded mode reads the advertiser-scoped analytics endpoints. The
  // example dataset stays fully local so the page renders signed out.
  useEffect(() => {
    if (example || !getAdvertiserToken()) return;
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

  const metrics = ([
    ["Verified views", verified.toLocaleString(), Eye, "#10b981"],
    [
      "Click-through rate",
      `${(impressions ? (clicks / impressions) * 100 : 0).toFixed(2)}%`,
      MousePointerClick,
      "#22d3ee",
    ],
    ["Ad spend", `$${(spendMicro / 1_000_000).toFixed(2)}`, Wallet, "#fbbf24"],
    [
      "Verification rate",
      `${(completion * 100).toFixed(1)}%`,
      Activity,
      "#10b981",
    ],
  ] as [string, string, typeof Eye, string][]).map(([label, value, Icon, color]) => ({
    label,
    value,
    Icon,
    color,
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

  const topics = campaign?.topics ?? EXAMPLE_TOPICS;
  const interestBase = topics.length ? topics : EXAMPLE_TOPICS;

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
          <option value="example">Example campaign</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <span data-testid="analytics-data-source">
          {example
            ? "Illustrative dataset"
            : totals
              ? "Recorded campaign analytics"
              : loadFailed
                ? "Advertiser session required"
                : "Loading recorded analytics…"}
        </span>
      </div>

      <div className="kpi-grid">
        {metrics.map(({ label, value, Icon, color }, i) => (
          <article className="kpi-card" key={label}>
            <div className="kpi-top">
              <span>{label}</span>
              <Icon size={14} />
            </div>
            <div className="kpi-value mono" data-testid={`ad-analytics-kpi-${i}`}>
              {value}
            </div>
            <div className="kpi-foot">
              {example ? "Sample analytics" : "Campaign-specific activity"}
            </div>
            {example && (
              <div className="kpi-chart">
                <Sparkline color={color} id={`ad-spark-${i}`} />
              </div>
            )}
          </article>
        ))}
      </div>

      {!example && !totals && !loadFailed && (
        <div className="campaign-analytics-empty" data-testid="campaign-analytics-empty">
          <Activity size={19} />
          <span>Loading recorded analytics for this campaign…</span>
        </div>
      )}

      {!example && loadFailed && (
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
            <span>VERIFIED VIEWS</span>
          </div>
          <div className="interest-bars">
            {interestBase.map((name, i) => {
              const count = example
                ? (EXAMPLE_INTEREST[i] ?? 0)
                : verified;
              const pct = example
                ? count
                : Math.min(100, (100 * count) / Math.max(1, verified));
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
