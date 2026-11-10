import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BrainCircuit,
  Code2,
  Cloud,
  Cpu,
  FlaskConical,
  ChartNoAxesCombined,
  Save,
  ArrowUpRight,
  Plus,
  Trash2,
  PenLine,
  LayoutList,
  Building2,
  LogOut,
} from "lucide-react";
import { toast } from "sonner";
import { INTEREST_CATEGORIES, minCpiForDuration } from "@meantime/shared";
import { PageHeader } from "../components/PageHeader";
import { Segments } from "../components/Meters";
import { CreativeFields } from "../components/studio/CreativeFields";
import { AdvancedOptions } from "../components/studio/AdvancedOptions";
import { CLUSTER_BY_NAME, NAME_BY_CLUSTER } from "../components/studio/geoNames";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import {
  ApiError,
  api,
  apiAsAdvertiser,
  setAdvertiserSession,
  revokeAdvertiserSession,
  getAdvertiserToken,
} from "../../lib/api";
import { useStore } from "../store";
import { defaultCreative, platforms, PLATFORM_ID_BY_LABEL } from "../content";
import { GEO_CLUSTERS } from "../content";

const targeting = [
  ["AI / ML", BrainCircuit],
  ["DevTools", Code2],
  ["Cloud", Cloud],
  ["Hardware", Cpu],
  ["Science", FlaskConical],
  ["Finance", ChartNoAxesCombined],
] as const;

interface Variant {
  headline: string;
  description: string;
  cta: string;
}

export interface FreshCampaign {
  id: string;
  name: string;
  variants: Variant[];
  topics: string[];
  bid: number;
  budget: number;
  url: string;
  duration_seconds: number;
  countries: string[];
  status: string;
}

const fresh = (): FreshCampaign => ({
  id: crypto.randomUUID(),
  name: "Something worth the wait.",
  variants: [
    { ...defaultCreative },
    {
      headline: "Less busywork. More building.",
      description: "One workspace for your next great project.",
      cta: "Start building",
    },
    {
      headline: "Good teams deserve great tools.",
      description: "Find your flow with the issue tracker built for speed.",
      cta: "Try Linear",
    },
  ],
  topics: ["AI / ML", "DevTools"],
  bid: 0.02,
  budget: 100,
  url: "https://linear.app",
  duration_seconds: 5,
  countries: [],
  status: "draft",
});

/** Reference-UI interest labels → shared interest IDs. */
const INTEREST_ID_BY_LABEL = new Map<string, string>(
  INTEREST_CATEGORIES.map((c) => [c.label, c.id] as const),
);

/**
 * The studio tiles use compact labels; the shared categories use longer
 * labels. These aliases keep the design's wording while targeting the
 * matching interest IDs.
 */
const INTEREST_ALIAS: Record<string, string> = {
  DevTools: "Developer tools",
  Cloud: "Cloud infrastructure",
  Science: "Physics",
};

/** Raw campaign row returned by GET /advertiser/campaigns. */
interface CampaignRow {
  id: string;
  name: string;
  status: string;
  headline: string;
  bodyText: string;
  ctaText: string;
  targetUrl: string;
  /** bigint columns arrive as JSON strings (see apps/api/src/index.ts). */
  dailyBudgetMicro: string | number;
  cpiMicro: string | number;
  durationSec: number;
  targetPlatforms: string[];
  targetGeoClusters: string[];
  targetInterestCategories: string[];
}

/** Variant row returned by GET /advertiser/campaigns/:id/variants. */
interface VariantRow {
  id: string;
  label: string;
  headline: string;
  bodyText: string;
  ctaText: string;
}

function toMicro(value: string | number): number {
  return typeof value === "number" ? value : Number(value);
}

/** Convert one saved campaign row into the studio's design shape. */
function rowToCampaign(row: CampaignRow): FreshCampaign {
  return {
    id: row.id,
    name: row.name,
    variants: [
      {
        headline: row.headline,
        description: row.bodyText,
        cta: row.ctaText,
      },
    ],
    topics: row.targetInterestCategories.map(
      (id) => INTEREST_CATEGORIES.find((c) => c.id === id)?.label ?? id,
    ),
    bid: toMicro(row.cpiMicro) / 1_000_000,
    budget: toMicro(row.dailyBudgetMicro) / 1_000_000,
    url: row.targetUrl,
    duration_seconds: row.durationSec,
    countries: row.targetGeoClusters.map((cluster) => NAME_BY_CLUSTER[cluster] ?? cluster),
    status: row.status,
  };
}

/** Server row + variant rows → studio shape with B/C creatives. */
function rowWithVariants(row: CampaignRow, variantRows: VariantRow[]): FreshCampaign {
  const base = rowToCampaign(row);
  const extras = variantRows
    .slice()
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((v) => ({ headline: v.headline, description: v.bodyText, cta: v.ctaText }));
  return {
    ...base,
    variants: [base.variants[0] ?? { ...defaultCreative }, ...extras],
  };
}

/** Advertiser session shape returned by register/login/refresh. */
interface AdvertiserSessionInfo {
  accessToken: string;
  refreshToken: string;
}

export function AdvertiserPage() {
  const { refresh } = useStore();
  const [savedRows, setSavedRows] = useState<CampaignRow[]>([]);
  const [campaign, setCampaign] = useState<FreshCampaign>(fresh);
  const [variant, setVariant] = useState(0);
  const [platform, setPlatform] = useState("ChatGPT");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"canvas" | "form">("canvas");
  const [previewRunning, setPreviewRunning] = useState(false);

  const [authed, setAuthed] = useState<boolean | null>(null);
  const [advEmail, setAdvEmail] = useState("");
  const [advPassword, setAdvPassword] = useState("");
  const [advCompany, setAdvCompany] = useState("");
  const [advRegistering, setAdvRegistering] = useState(false);
  const [advBusy, setAdvBusy] = useState(false);

  const campaigns = savedRows.map(rowToCampaign);
  const saved = campaigns.some((c) => c.id === campaign.id);
  const creative = campaign.variants[variant] ?? { ...defaultCreative };
  const views = Math.floor((campaign.budget * 7) / campaign.bid);

  // Restore the advertiser session from localStorage once mounted, then
  // load the advertiser's campaigns under that token.
  useEffect(() => {
    const has = !!getAdvertiserToken();
    setAuthed(has);
    if (!has) return;
    apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns")
      .then((rows) => setSavedRows(rows))
      .catch(() => setSavedRows([]));
  }, []);

  const edit = useCallback(
    (key: keyof Variant, value: string) => {
      setCampaign((c) => ({
        ...c,
        variants: c.variants.map((v, i) => (i === variant ? { ...v, [key]: value } : v)),
      }));
    },
    [variant],
  );

  const change = useCallback((values: Partial<FreshCampaign>) => {
    setCampaign((c) => ({ ...c, ...values }));
  }, []);

  /** Design dollars → integer micro-dollars; labels → interest IDs. */
  const campaignPayload = (status: string) => {
    const main = campaign.variants[0];
    if (!main) throw new Error("Missing creative");
    const duration = campaign.duration_seconds || 5;
    const minBidMicro = minCpiForDuration(duration);
    const bidMicro = Math.max(minBidMicro, Math.round(campaign.bid * 1_000_000));
    const interestIds = campaign.topics
      .map((t) => {
        const canonical = INTEREST_ALIAS[t] ?? t;
        return INTEREST_ID_BY_LABEL.get(canonical) ?? canonical;
      })
      .filter((id): id is string => Boolean(id));
    const geoClusters = Array.from(
      new Set(
        campaign.countries
          .map((name) => CLUSTER_BY_NAME[name] ?? name)
          .filter((cluster) => GEO_CLUSTERS.includes(cluster)),
      ),
    );
    return {
      name: campaign.name.trim(),
      headline: main.headline.trim(),
      bodyText: main.description.trim(),
      ctaText: main.cta.trim(),
      targetUrl: campaign.url.trim(),
      dailyBudgetMicro: Math.round(campaign.budget * 1_000_000),
      cpiMicro: bidMicro,
      durationSec: duration,
      targetPlatforms: Array.from(
        new Set(platforms.map((p) => PLATFORM_ID_BY_LABEL[p])),
      ),
      targetGeoClusters: geoClusters,
      targetInterestCategories: interestIds,
      // B and C travel as variants; A lives in the main columns.
      variants: campaign.variants.slice(1).map((v) => ({
        headline: v.headline.trim(),
        description: v.description.trim(),
        cta: v.cta.trim(),
      })),
      status,
    };
  };

  const save = useCallback(
    async (status: "draft" | "pending") => {
      if (
        !campaign.name.trim() ||
        !campaign.topics.length ||
        campaign.variants.some((v) => !v.headline.trim() || !v.description.trim() || !v.cta.trim())
      ) {
        toast.error("Complete each creative and select an interest.");
        return;
      }
      try {
        const u = new URL(campaign.url);
        if (!["https:", "http:"].includes(u.protocol)) throw new Error("bad url");
      } catch {
        toast.error("Add a valid destination URL.");
        return;
      }
      setBusy(true);
      try {
        const payload = campaignPayload(status);
        if (saved) {
          const updated = await apiAsAdvertiser<{
            campaign: { id: string; status: string };
          }>(`/advertiser/campaigns/${campaign.id}`, { method: "put", json: payload });
          // The route re-derives status from moderation; trust the server.
          change({
            status: updated.campaign.status,
          });
        } else {
          const created = await apiAsAdvertiser<{
            campaign: { id: string; status: string };
          }>("/advertiser/campaigns", { method: "post", json: payload });
          // Keep the studio on the server's identity and status once the row exists.
          change({
            id: created.campaign.id,
            status: created.campaign.status,
          });
          const listed = await apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns");
          setSavedRows(listed);
        }
        toast.success(status === "draft" ? "Creative saved." : "Sent for review.");
        void refresh();
      } catch (err) {
        const message =
          err instanceof ApiError && err.status === 400
            ? "Check the fields and try again."
            : err instanceof ApiError && err.status === 401
              ? "Sign in as an advertiser to save."
              : "Could not save. Please try again.";
        toast.error(message);
      } finally {
        setBusy(false);
      }
    },
    [campaign, change, refresh, saved],
  );

  const remove = useCallback(async () => {
    if (!window.confirm("Delete this creative?")) return;
    try {
      await apiAsAdvertiser(`/advertiser/campaigns/${campaign.id}`, { method: "delete" });
      const listed = await apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns");
      setSavedRows(listed);
      setCampaign(fresh());
      setVariant(0);
      void refresh();
    } catch {
      toast.error("Could not delete. Please try again.");
    }
  }, [campaign.id, refresh]);

  /** Load a saved campaign into the studio, pulling its B/C variants. */
  const loadCampaign = useCallback(
    async (id: string) => {
      const row = savedRows.find((r) => r.id === id);
      if (!row) return;
      setCampaign(rowToCampaign(row));
      setVariant(0);
      try {
        const variantRows = await apiAsAdvertiser<VariantRow[]>(
          `/advertiser/campaigns/${id}/variants`,
        );
        setCampaign(rowWithVariants(row, variantRows));
      } catch {
        // The base creative still loads if variants fail to fetch.
      }
    },
    [savedRows],
  );

  /** Advertiser session separate from the viewer token. */
  const submitAdvAuth = useCallback(async () => {
    if (!advEmail.trim() || !advPassword) {
      toast.error("Enter your advertiser email and password.");
      return;
    }
    if (advRegistering && advPassword.length < 10) {
      toast.error("Use a password of at least 10 characters.");
      return;
    }
    setAdvBusy(true);
    try {
      const path = advRegistering ? "/advertiser/register" : "/advertiser/login";
      const json = advRegistering
        ? {
            email: advEmail.trim().toLowerCase(),
            password: advPassword,
            companyName: advCompany.trim() || "My brand",
          }
        : { email: advEmail.trim().toLowerCase(), password: advPassword };
      // Register and login are unauthenticated: they hand back the session.
      const res = await api<AdvertiserSessionInfo>(path, { method: "post", json });
      setAdvertiserSession({
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
      });
      setAdvPassword("");
      setAuthed(true);
      const listed = await apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns");
      setSavedRows(listed);
      toast.success(advRegistering ? "Advertiser account created." : "Signed in as advertiser.");
    } catch (err) {
      const message =
        err instanceof ApiError && err.status === 401
          ? "Email or password is incorrect."
          : err instanceof ApiError && err.status === 409
            ? "An account with that email already exists."
            : err instanceof ApiError && err.status === 429
              ? "Too many attempts. Please wait a few minutes."
              : "Could not sign in. Try again.";
      toast.error(message);
    } finally {
      setAdvBusy(false);
    }
  }, [advCompany, advEmail, advPassword, advRegistering]);

  const signOutAdvertiser = useCallback(async () => {
    await revokeAdvertiserSession();
    setAuthed(false);
    setSavedRows([]);
    setCampaign(fresh());
    setVariant(0);
  }, []);

  // While the stored session is still being checked, keep the page quiet.
  if (authed === null) {
    return (
      <div className="page-container advertiser-page studio-v2">
        <PageHeader eyebrow="ADVERTISER / CREATIVE STUDIO" title="Make the moment yours." />
        <p className="muted studio-auth-note">Checking your session…</p>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="page-container advertiser-page studio-v2">
        <PageHeader eyebrow="ADVERTISER / CREATIVE STUDIO" title="Make the moment yours.">
          <Link
            to="/advertiser/analytics"
            className="button secondary"
            data-testid="advertiser-analytics-link"
          >
            <ChartNoAxesCombined size={14} />
            Campaign insights
          </Link>
        </PageHeader>
        <form
          className="studio-auth"
          data-testid="advertiser-auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitAdvAuth();
          }}
        >
          <Building2 size={22} />
          <h2>{advRegistering ? "Create an advertiser account" : "Sign in as an advertiser"}</h2>
          <p>
            Advertiser sessions are separate from your member account. Sign in to
            build, target, and launch campaigns in the studio.
          </p>
          {advRegistering && (
            <input
              type="text"
              placeholder="Company name"
              aria-label="Company name"
              data-testid="advertiser-company"
              maxLength={80}
              value={advCompany}
              onChange={(e) => setAdvCompany(e.target.value)}
            />
          )}
          <input
            type="email"
            placeholder="Work email"
            aria-label="Work email"
            data-testid="advertiser-email"
            autoComplete="email"
            required
            value={advEmail}
            onChange={(e) => setAdvEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder={advRegistering ? "Password (10+ characters)" : "Password"}
            aria-label="Password"
            data-testid="advertiser-password"
            autoComplete={advRegistering ? "new-password" : "current-password"}
            required
            minLength={advRegistering ? 10 : 1}
            value={advPassword}
            onChange={(e) => setAdvPassword(e.target.value)}
          />
          <button type="submit" className="button primary" disabled={advBusy} data-testid="advertiser-auth-submit">
            {advRegistering ? "Create account" : "Sign in"}
          </button>
          <button
            type="button"
            className="button text-button"
            onClick={() => setAdvRegistering(!advRegistering)}
            data-testid="advertiser-auth-toggle"
          >
            {advRegistering ? "Back to sign in" : "Create an advertiser account"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="page-container advertiser-page studio-v2">
      <PageHeader eyebrow="ADVERTISER / CREATIVE STUDIO" title="Make the moment yours.">
        <Link
          to="/advertiser/analytics"
          search={{ campaign: saved ? campaign.id : undefined }}
          className="button secondary"
          data-testid="advertiser-analytics-link"
        >
          <ChartNoAxesCombined size={14} />
          Campaign insights
        </Link>
        <button
          type="button"
          className="button text-button"
          onClick={() => void signOutAdvertiser()}
          data-testid="advertiser-signout"
        >
          <LogOut size={13} />
          Sign out
        </button>
        <button
          type="button"
          className="button primary"
          disabled={busy || previewRunning}
          data-testid="submit-campaign-button"
          onClick={() => save("pending")}
        >
          Send for review
          <ArrowUpRight size={14} />
        </button>
      </PageHeader>

      <div className="studio-projectbar">
        <div className="project-name">
          <input
            data-testid="campaign-name"
            aria-label="Campaign name"
            maxLength={80}
            value={campaign.name}
            onChange={(e) => change({ name: e.target.value })}
          />
          <span className="mono" data-testid="campaign-status">
            {campaign.status.toUpperCase()}
          </span>
        </div>
        <div className="project-actions">
          <select
            className="select-control"
            data-testid="saved-campaign-select"
            aria-label="Saved campaign"
            disabled={previewRunning}
            value={saved ? campaign.id : ""}
            onChange={(e) => {
              void loadCampaign(e.target.value);
            }}
          >
            <option disabled value="">
              Saved campaigns
            </option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button"
            title="New campaign"
            data-testid="new-campaign-button"
            disabled={previewRunning}
            onClick={() => {
              setCampaign(fresh());
              setVariant(0);
            }}
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Delete campaign"
            data-testid="delete-campaign-button"
            disabled={previewRunning || !saved}
            onClick={() => void remove()}
          >
            <Trash2 size={14} />
          </button>
          <button
            type="button"
            className="button secondary small"
            disabled={busy || previewRunning}
            data-testid="save-campaign-button"
            onClick={() => save("draft")}
          >
            <Save size={13} />
            Save draft
          </button>
        </div>
      </div>

      <div className="studio-layout">
        <aside className="targeting-dock">
          <div className="panel-header">
            <h2>The right minds.</h2>
            <span>01</span>
          </div>
          <div className="targeting-tiles">
            {targeting.map(([t, Icon]) => (
              <button
                type="button"
                key={t}
                data-testid={`target-${t.replaceAll(" ", "-")}`}
                className={campaign.topics.includes(t) ? "selected" : ""}
                onClick={() =>
                  change({
                    topics: campaign.topics.includes(t)
                      ? campaign.topics.filter((x) => x !== t)
                      : [...campaign.topics, t],
                  })
                }
              >
                <Icon size={20} />
                <span>{t}</span>
              </button>
            ))}
          </div>
          <div className="bid-control">
            <div className="panel-header">
              <h2>Your bid.</h2>
              <span>CPVV</span>
            </div>
            <div className="bid-value mono" data-testid="bid-value">
              ${campaign.bid.toFixed(3)}
              <span>/ view</span>
            </div>
            <input
              aria-label="CPVV bid"
              data-testid="campaign-bid-slider"
              className="range"
              type="range"
              min="0.01"
              max="0.05"
              step="0.001"
              value={campaign.bid}
              onChange={(e) => change({ bid: +e.target.value })}
            />
            <div className="range-ends mono">
              <span>$0.010</span>
              <span>$0.050</span>
            </div>
          </div>
          <div className="budget-control">
            <div className="panel-header">
              <h2>Daily budget</h2>
              <span className="mono" data-testid="budget-value">
                ${campaign.budget}
              </span>
            </div>
            <input
              aria-label="Daily budget"
              data-testid="campaign-budget-slider"
              className="range"
              type="range"
              min="10"
              max="1000"
              step="10"
              value={campaign.budget}
              onChange={(e) => change({ budget: +e.target.value })}
            />
          </div>
          <AdvancedOptions campaign={campaign} onChange={change} />
          <div className="forecast-block">
            <div className="panel-header">
              <h2>Weekly forecast</h2>
              <span>ESTIMATE</span>
            </div>
            <div className="forecast-number mono" data-testid="forecast-views">
              {views.toLocaleString()}
              <span>verified views</span>
            </div>
            <Segments id="forecast-meter" value={((campaign.bid - 0.01) / 0.04) * 100} />
          </div>
        </aside>

        <section className="creative-workspace">
          <div className="canvas-toolbar">
            <div className="segmented-switch variant-tabs">
              {["A", "B", "C"].map((v, i) => (
                <button
                  type="button"
                  key={v}
                  data-testid={`variant-${v}`}
                  disabled={previewRunning}
                  className={variant === i ? "selected" : ""}
                  onClick={() => setVariant(i)}
                >
                  Variant {v}
                </button>
              ))}
            </div>
            <div className="editor-mode-switch">
              <button
                type="button"
                className={mode === "canvas" ? "selected" : ""}
                data-testid="editor-mode-canvas"
                onClick={() => setMode("canvas")}
              >
                <PenLine size={13} />
                On canvas
              </button>
              <button
                type="button"
                className={mode === "form" ? "selected" : ""}
                data-testid="editor-mode-form"
                onClick={() => setMode("form")}
              >
                <LayoutList size={13} />
                Visual form
              </button>
            </div>
          </div>

          {mode === "form" && <CreativeFields creative={creative} onChange={edit} />}

          <div className="studio-host-select">
            <span>HOST PREVIEW</span>
            <select
              value={platform}
              disabled={previewRunning}
              aria-label="Creative host"
              data-testid="studio-host-select"
              onChange={(e) => setPlatform(e.target.value)}
            >
              {platforms.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <span className="mono" data-testid="studio-duration-preview">
              {campaign.duration_seconds || 5}s view
            </span>
          </div>

          <ChatWorkspace
            key={campaign.id}
            id="studio-chat"
            platform={platform}
            campaign={campaign}
            variantIndex={variant}
            editable
            onCreativeChange={edit}
            previewAlways
            showPopup={false}
            onActivity={setPreviewRunning}
          />

          <div className="studio-copy-counts">
            <span>
              Headline{" "}
              <b className="mono" data-testid="headline-character-count">
                {creative.headline.length}/70
              </b>
            </span>
            <span>
              Description{" "}
              <b className="mono" data-testid="description-character-count">
                {creative.description.length}/140
              </b>
            </span>
            <span>
              CTA <b className="mono">{creative.cta.length}/20</b>
            </span>
          </div>

          <label className="destination-bar">
            <ArrowUpRight size={14} />
            <input
              aria-label="Ad destination URL"
              data-testid="campaign-destination-url"
              value={campaign.url}
              onChange={(e) => change({ url: e.target.value })}
            />
            <span>DESTINATION URL</span>
          </label>

          <div className="studio-bottom-note">
            <span>Creative variants · No traffic assignment</span>
            <span>Preview only · Not billed</span>
          </div>
        </section>
      </div>
    </div>
  );
}
