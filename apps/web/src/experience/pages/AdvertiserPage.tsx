import { useCallback, useEffect, useRef, useState } from "react";
import { Link, getRouteApi, useBlocker, useNavigate } from "@tanstack/react-router";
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
  Building2,
  LogOut,
  ShieldCheck,
  Wallet,
  Pause,
  Play,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  AD_COPY_LIMITS,
  BID_PRESETS_CPM_MICRO,
  BID_SLIDER_MAX_CPM_MICRO,
  MAX_CAMPAIGN_VARIANTS,
} from "@meantime/shared/constants";
import { INTEREST_CATEGORIES, minCpiForDuration } from "@meantime/shared";
import { PageHeader } from "../components/PageHeader";
import { Segments } from "../components/Meters";
import { NumberField } from "../components/NumberField";
import { RangeStepper } from "../components/RangeStepper";
import { CreativeFields } from "../components/studio/CreativeFields";
import { AdvancedOptions } from "../components/studio/AdvancedOptions";
import { AdvertiserFunds, type PayIntent } from "../components/studio/AdvertiserFunds";
import { CLUSTER_BY_NAME, NAME_BY_CLUSTER } from "../components/studio/geoNames";
import { ChatWorkspace } from "../chat/ChatWorkspace";
import { CodeField, TwoFactorPanel, mfaMessage, normalizeCode } from "../components/TwoFactor";
import type { CopyKey } from "../components/AdBox";
import {
  ApiError,
  api,
  apiAsAdvertiser,
  setAdvertiserSession,
  revokeAdvertiserSession,
  getAdvertiserToken,
  ADVERTISER_SIGNED_OUT_EVENT,
} from "../../lib/api";
import {
  clearStudioDraft,
  readStudioDraft,
  writeStudioDraft,
  type StudioDraft,
} from "../../lib/studio-draft";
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
  /** Server id of a saved B/C variant; absent for A and for unsaved copy. */
  id?: string;
  headline: string;
  description: string;
  cta: string;
}

export interface FreshCampaign {
  id: string;
  name: string;
  /** A first, then B and C. Labels come from position, so removing B makes C the new B. */
  variants: Variant[];
  topics: string[];
  /** Dollars per verified view; the studio shows it per 1,000 views (CPM). */
  bid: number;
  /** Daily cap in dollars: the most the campaign spends in one day. */
  budget: number;
  /** Optional total cap in dollars: the most the campaign ever spends. */
  totalCap: number | null;
  /** Dollars already spent (saved campaigns only), so the forecast can respect the total cap. */
  spentTotal: number;
  url: string;
  /** Campaign-wide logo data URL; null shows the link's monogram. */
  logo: string | null;
  duration_seconds: number;
  countries: string[];
  status: string;
}

const variantLabel = (index: number) => String.fromCharCode(65 + index);

/** Mirrors campaignVariantCopySchema / campaignInputSchema minimums in @meantime/shared. */
const COPY_MIN = { headline: 4, description: 10, cta: 2 } as const;

function hasCopy(v: Variant): boolean {
  return Boolean(v.headline.trim() || v.description.trim() || v.cta.trim());
}

function sameCopy(a: Variant, b: Variant): boolean {
  return (
    a.headline.trim() === b.headline.trim() &&
    a.description.trim() === b.description.trim() &&
    a.cta.trim() === b.cta.trim()
  );
}

// A new campaign starts with one creative (A); B and C are added on demand.
const fresh = (): FreshCampaign => ({
  id: crypto.randomUUID(),
  name: "Something worth the wait.",
  variants: [
    {
      headline: defaultCreative.headline,
      description: defaultCreative.description,
      cta: defaultCreative.cta,
    },
  ],
  topics: ["AI / ML", "DevTools"],
  bid: 0.0025,
  budget: 100,
  totalCap: null,
  spentTotal: 0,
  url: defaultCreative.url,
  logo: null,
  duration_seconds: 5,
  countries: [],
  status: "draft",
});

/** What the advertiser edits, for telling unsaved work apart; id, status and spend come from the server. */
function draftOf(c: FreshCampaign): StudioDraft {
  return {
    name: c.name,
    variants: c.variants.map(({ headline, description, cta }) => ({
      headline,
      description,
      cta,
    })),
    topics: c.topics,
    bid: c.bid,
    budget: c.budget,
    totalCap: c.totalCap,
    url: c.url,
    logo: c.logo,
    duration_seconds: c.duration_seconds,
    countries: c.countries,
  };
}

// Variant ids are part of a saved campaign's edits: removing B is a change.
const editsOf = (c: FreshCampaign) =>
  JSON.stringify({ ...draftOf(c), ids: c.variants.map((v) => v.id ?? null) });

const money = (dollars: number) =>
  `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The weekly forecast is a range. The top assumes the daily cap is spent
 * every day (and stops at what is left of the total cap); the bottom assumes
 * a quarter of that, which is where narrow targeting or higher competing
 * bids tend to land. Views are spend ÷ price per view, so both ends are
 * "verified views you would pay for", never a promise.
 */
const FORECAST_LOW_SHARE = 0.25;
// The daily slider covers $10–$1,000; a typed figure may go further.
const DAILY_CAP_TYPED_MAX = 100_000;
const TOTAL_CAP_TYPED_MAX = 1_000_000;

function weeklyForecast(c: FreshCampaign, cpm: number) {
  const week = c.budget * 7;
  const remaining = c.totalCap === null ? null : Math.max(0, c.totalCap - c.spentTotal);
  const high = remaining === null ? week : Math.min(week, remaining);
  const low = high * FORECAST_LOW_SHARE;
  const viewsFor = (spend: number) => (cpm > 0 ? Math.floor((spend * 1000) / cpm) : 0);
  return {
    week,
    remaining,
    capped: remaining !== null && remaining < week,
    high,
    low,
    viewsHigh: viewsFor(high),
    viewsLow: viewsFor(low),
  };
}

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
  logoDataUrl?: string | null;
  /** bigint columns arrive as JSON strings (see apps/api/src/index.ts). */
  dailyBudgetMicro: string | number;
  totalBudgetMicro?: string | number | null;
  spentTotalMicro?: string | number;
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
    totalCap:
      row.totalBudgetMicro === null || row.totalBudgetMicro === undefined
        ? null
        : toMicro(row.totalBudgetMicro) / 1_000_000,
    spentTotal: row.spentTotalMicro === undefined ? 0 : toMicro(row.spentTotalMicro) / 1_000_000,
    url: row.targetUrl,
    logo: row.logoDataUrl ?? null,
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
    .map((v) => ({
      id: v.id,
      headline: v.headline,
      description: v.bodyText,
      cta: v.ctaText,
    }));
  return {
    ...base,
    variants: [base.variants[0] ?? { ...defaultCreative }, ...extras],
  };
}

const bidMicroOf = (c: FreshCampaign, cpm: number) =>
  // CPM in cents → micro per view is exact: $2.50 / 1,000 = 2,500 micro.
  Math.max(minCpiForDuration(c.duration_seconds || 5), Math.round(cpm * 100) * 10);
const capMicroOf = (c: FreshCampaign) =>
  c.totalCap === null ? null : Math.round(c.totalCap * 1_000_000);
const sortedKey = (xs: string[]) => [...xs].sort().join("\u0000");

/**
 * The edit a live campaign can take without going back to review: bid, daily
 * cap, total cap, and removing B/C variants. Anything else (copy, link, logo,
 * targeting, duration, name) returns null and goes through the full save.
 */
function settingsOnlyChange(current: FreshCampaign, base: FreshCampaign) {
  const [a, baseA] = [current.variants[0], base.variants[0]];
  if (!a || !baseA || !sameCopy(a, baseA)) return null;
  if (
    current.name.trim() !== base.name.trim() ||
    current.url.trim() !== base.url.trim() ||
    current.logo !== base.logo ||
    (current.duration_seconds || 5) !== (base.duration_seconds || 5) ||
    sortedKey(current.topics) !== sortedKey(base.topics) ||
    sortedKey(current.countries) !== sortedKey(base.countries)
  ) {
    return null;
  }
  // Kept variants must be saved rows, in their saved order, with unchanged copy.
  const baseExtras = base.variants.slice(1);
  const kept = current.variants.slice(1);
  let cursor = 0;
  for (const v of kept) {
    if (!v.id) return null;
    while (cursor < baseExtras.length && baseExtras[cursor]?.id !== v.id) cursor += 1;
    const match = baseExtras[cursor];
    if (!match || !sameCopy(v, match)) return null;
    cursor += 1;
  }
  const keptIds = new Set(kept.map((v) => v.id));
  const removedIds = baseExtras.flatMap((v) => (v.id && !keptIds.has(v.id) ? [v.id] : []));
  return { removedIds };
}

const studioRoute = getRouteApi("/advertiser/");

/** Advertiser session shape returned by register/login/refresh. */
interface AdvertiserMfaChallenge {
  mfaRequired: true;
  mfaToken: string;
}

interface AdvertiserSessionInfo {
  accessToken: string;
  refreshToken: string;
}

export function AdvertiserPage() {
  const { refresh } = useStore();
  const [savedRows, setSavedRows] = useState<CampaignRow[]>([]);
  const [campaign, setCampaign] = useState<FreshCampaign>(fresh);
  // The campaign as last loaded from or saved to the server, to tell a
  // settings-only edit (no review) from a creative edit (review).
  const [baseline, setBaseline] = useState<FreshCampaign | null>(null);
  // The deep link waits for the first campaign list, which may be empty.
  const [rowsLoaded, setRowsLoaded] = useState(false);
  const [variant, setVariant] = useState(0);
  const [platform, setPlatform] = useState("ChatGPT");
  const [busy, setBusy] = useState(false);
  const [previewRunning, setPreviewRunning] = useState(false);

  const [authed, setAuthed] = useState<boolean | null>(null);
  const [advEmail, setAdvEmail] = useState("");
  const [advPassword, setAdvPassword] = useState("");
  const [advCompany, setAdvCompany] = useState("");
  const [advRegistering, setAdvRegistering] = useState(false);
  const [advBusy, setAdvBusy] = useState(false);
  // Set when the password was right and the account has 2FA on.
  const [advMfaToken, setAdvMfaToken] = useState<string | null>(null);
  const [advCode, setAdvCode] = useState("");
  const [advCodeError, setAdvCodeError] = useState<string | null>(null);
  const [showSecurity, setShowSecurity] = useState(false);
  const [balanceMicro, setBalanceMicro] = useState<number | null>(null);
  const [payFor, setPayFor] = useState<PayIntent | null>(null);
  const { pay, campaign: linkedCampaign } = studioRoute.useSearch();
  const navigate = useNavigate();
  // The untouched new campaign, so opening the studio and leaving is not "unsaved work".
  const [pristine] = useState(() => editsOf(fresh()));
  const [draftChecked, setDraftChecked] = useState(false);

  const campaigns = savedRows.map(rowToCampaign);
  const saved = campaigns.some((c) => c.id === campaign.id);
  // A save that removes variants can leave the selection past the end.
  const variantIndex = Math.max(0, Math.min(variant, campaign.variants.length - 1));
  const creative = campaign.variants[variantIndex] ?? { ...defaultCreative };
  // Bids are quoted per 1,000 verified views (CPM) and settle per view. The
  // floor scales with the required view time.
  const floorCpm = (minCpiForDuration(campaign.duration_seconds || 5) * 1000) / 1_000_000;
  const maxCpm = BID_SLIDER_MAX_CPM_MICRO / 1_000_000;
  const cpm = Math.max(floorCpm, Math.round(campaign.bid * 1000 * 100) / 100);
  const forecast = weeklyForecast(campaign, cpm);
  const live = saved && (campaign.status === "active" || campaign.status === "paused");
  const dirty = saved
    ? baseline?.id === campaign.id && editsOf(campaign) !== editsOf(baseline)
    : editsOf(campaign) !== pristine;
  // Approval and payment are separate: an approved campaign is `active` but
  // prefetch skips it until the balance covers one verified view.
  const awaitingFunds =
    saved &&
    campaign.status === "active" &&
    balanceMicro !== null &&
    balanceMicro < campaign.bid * 1_000_000;
  const statusLabel = !saved
    ? campaign.status.toUpperCase()
    : campaign.status === "active"
      ? awaitingFunds
        ? "APPROVED · PAY TO GO LIVE"
        : balanceMicro === null
          ? "APPROVED"
          : "LIVE"
      : campaign.status.toUpperCase();

  const requestPayment = useCallback((target: { id: string; name: string; budget: number }) => {
    setPayFor({
      campaignId: target.id,
      campaignName: target.name,
      // A day of budget is a sensible first top-up; the form clamps it.
      amountMicro: Math.round(target.budget * 1_000_000),
      nonce: Date.now(),
    });
  }, []);

  // Restore the advertiser session from localStorage once mounted, then
  // load the advertiser's campaigns under that token.
  useEffect(() => {
    const has = !!getAdvertiserToken();
    setAuthed(has);
    if (!has) return;
    apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns")
      .then((rows) => setSavedRows(rows))
      .catch(() => setSavedRows([]))
      .finally(() => setRowsLoaded(true));
  }, []);

  // A refresh that fails (expired or revoked session) clears the stored
  // session; drop back to the sign-in card instead of leaving panels that
  // can only answer 401.
  useEffect(() => {
    const signedOut = () => {
      setAuthed(false);
      setSavedRows([]);
      toast.info("Your advertiser session ended. Sign in again.");
    };
    window.addEventListener(ADVERTISER_SIGNED_OUT_EVENT, signedOut);
    return () => window.removeEventListener(ADVERTISER_SIGNED_OUT_EVENT, signedOut);
  }, []);

  /** Start a new campaign, picking up the unsaved one this browser kept, if any. */
  const startCampaign = useCallback(() => {
    const draft = readStudioDraft();
    const next = draft ? { ...fresh(), ...draft } : fresh();
    setCampaign(next);
    setBaseline(null);
    setVariant(0);
    if (!draft) return;
    toast.info("Picked up your unsaved campaign.", {
      duration: 8000,
      action: {
        label: "Discard",
        onClick: () => {
          clearStudioDraft();
          // Only if the restored campaign is still the one open.
          setCampaign((c) => (c.id === next.id ? fresh() : c));
          setVariant(0);
        },
      },
    });
  }, []);

  // Once signed in, reopen an unsaved campaign from an earlier visit. A link
  // to a particular campaign opens that instead; the draft waits.
  useEffect(() => {
    if (authed !== true || draftChecked) return;
    setDraftChecked(true);
    if (!linkedCampaign && !pay) startCampaign();
  }, [authed, draftChecked, linkedCampaign, pay, startCampaign]);

  // Keep an unsaved new campaign as it is typed. Saved campaigns live on the server.
  useEffect(() => {
    if (authed !== true || !draftChecked || saved) return;
    if (dirty) writeStudioDraft(draftOf(campaign));
    else clearStudioDraft();
  }, [authed, campaign, dirty, draftChecked, saved]);

  /** Ask before work is thrown away. A discarded new campaign leaves no draft behind. */
  const confirmDiscard = useCallback(() => {
    if (!dirty) return true;
    const ok = window.confirm(
      saved ? "Discard your unsaved changes to this campaign?" : "Discard this unsaved campaign?",
    );
    if (ok && !saved) clearStudioDraft();
    return ok;
  }, [dirty, saved]);

  // Leaving the studio with edits to a saved campaign asks first, in the app
  // and on reload or close. A new campaign is kept as a draft, so it need not.
  const guard = useRef({ dirty, saved });
  guard.current = { dirty, saved };
  useBlocker({
    shouldBlockFn: ({ current, next }) => {
      if (current.pathname === next.pathname) return false;
      if (!guard.current.dirty || !guard.current.saved) return false;
      return !window.confirm("Leave without saving your changes to this campaign?");
    },
    enableBeforeUnload: () => guard.current.dirty && guard.current.saved,
  });

  const edit = useCallback(
    (key: CopyKey, value: string) => {
      setCampaign((c) => ({
        ...c,
        variants: c.variants.map((v, i) => (i === variantIndex ? { ...v, [key]: value } : v)),
      }));
    },
    [variantIndex],
  );

  const change = useCallback((values: Partial<FreshCampaign>) => {
    setCampaign((c) => ({ ...c, ...values }));
  }, []);

  const setCpm = (dollars: number) =>
    change({
      bid: Math.max(floorCpm, Math.min(maxCpm, Math.round(dollars * 100) / 100)) / 1000,
    });

  // A new variant starts as a copy of A, so the advertiser changes the one
  // line they want to test rather than writing a whole ad from scratch.
  const addVariant = () => {
    if (campaign.variants.length >= MAX_CAMPAIGN_VARIANTS) return;
    const a = campaign.variants[0];
    const next = campaign.variants.length;
    change({
      variants: [
        ...campaign.variants,
        {
          headline: a?.headline ?? "",
          description: a?.description ?? "",
          cta: a?.cta ?? "",
        },
      ],
    });
    setVariant(next);
  };

  const removeVariant = (index: number) => {
    const target = campaign.variants[index];
    if (index === 0 || !target) return;
    const label = variantLabel(index);
    const servingNote =
      live && target.id
        ? " Once you save, it stops serving; its past views stay in your reports."
        : "";
    if (hasCopy(target) && !window.confirm(`Remove variant ${label}?${servingNote}`)) return;
    change({ variants: campaign.variants.filter((_, i) => i !== index) });
    // Later variants shift down a letter; keep the same creative selected.
    setVariant((v) => (v > index ? v - 1 : v === index ? index - 1 : v));
  };

  /** Design dollars → integer micro-dollars; labels → interest IDs. */
  const campaignPayload = (status: string) => {
    const main = campaign.variants[0];
    if (!main) throw new Error("Missing creative");
    const duration = campaign.duration_seconds || 5;
    const bidMicro = bidMicroOf(campaign, cpm);
    const totalBudgetMicro = capMicroOf(campaign);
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
      logoDataUrl: campaign.logo,
      dailyBudgetMicro: Math.round(campaign.budget * 1_000_000),
      // Omitted means "no total cap"; the update route clears a previous one.
      ...(totalBudgetMicro === null ? {} : { totalBudgetMicro }),
      cpiMicro: bidMicro,
      durationSec: duration,
      targetPlatforms: Array.from(new Set(platforms.map((p) => PLATFORM_ID_BY_LABEL[p]))),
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

  /** Fetch a saved campaign with its B/C variants into the studio, and remember it as the baseline. */
  const openCampaign = useCallback(async (row: CampaignRow) => {
    const base = rowToCampaign(row);
    setCampaign(base);
    setBaseline(base);
    setVariant(0);
    try {
      const variantRows = await apiAsAdvertiser<VariantRow[]>(
        `/advertiser/campaigns/${row.id}/variants`,
      );
      const full = rowWithVariants(row, variantRows);
      setCampaign(full);
      setBaseline(full);
    } catch {
      // The base creative still loads if variants fail to fetch.
    }
  }, []);

  const reloadAfterSave = useCallback(
    async (id: string) => {
      const listed = await apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns");
      setSavedRows(listed);
      const row = listed.find((r) => r.id === id);
      if (!row) return;
      const keep = variant;
      await openCampaign(row);
      setVariant(keep);
    },
    [openCampaign, variant],
  );

  const save = useCallback(
    async (status: "draft" | "pending") => {
      if (!campaign.name.trim() || !campaign.topics.length) {
        toast.error("Name the campaign and select an interest.");
        return;
      }
      for (const [i, v] of campaign.variants.entries()) {
        const label = `Variant ${variantLabel(i)}`;
        if (v.headline.trim().length < COPY_MIN.headline) {
          toast.error(`${label}: the headline needs at least ${COPY_MIN.headline} characters.`);
          setVariant(i);
          return;
        }
        if (v.description.trim().length < COPY_MIN.description) {
          toast.error(
            `${label}: the description needs at least ${COPY_MIN.description} characters.`,
          );
          setVariant(i);
          return;
        }
        if (v.cta.trim().length < COPY_MIN.cta) {
          toast.error(`${label}: the button text needs at least ${COPY_MIN.cta} characters.`);
          setVariant(i);
          return;
        }
        const twin = campaign.variants.findIndex((other, j) => j < i && sameCopy(other, v));
        if (twin !== -1) {
          toast.error(
            `${label} is the same as variant ${variantLabel(twin)}. Change a line to test something.`,
          );
          setVariant(i);
          return;
        }
      }
      if (campaign.totalCap !== null && campaign.totalCap < 1) {
        toast.error("Set a total cap of at least $1.00, or turn it off.");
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
        // A live campaign whose copy, link and targeting are unchanged keeps
        // serving: removed variants are deleted and the bid and caps are
        // patched in place. Everything else goes back to review.
        const settingsOnly =
          live && baseline?.id === campaign.id ? settingsOnlyChange(campaign, baseline) : null;
        if (settingsOnly && baseline) {
          const patch: {
            cpiMicro?: number;
            dailyBudgetMicro?: number;
            totalBudgetMicro?: number | null;
          } = {};
          const bidMicro = bidMicroOf(campaign, cpm);
          if (bidMicro !== bidMicroOf(baseline, Math.round(baseline.bid * 1000 * 100) / 100))
            patch.cpiMicro = bidMicro;
          const dailyMicro = Math.round(campaign.budget * 1_000_000);
          if (dailyMicro !== Math.round(baseline.budget * 1_000_000))
            patch.dailyBudgetMicro = dailyMicro;
          const capMicro = capMicroOf(campaign);
          if (capMicro !== capMicroOf(baseline)) patch.totalBudgetMicro = capMicro;
          if (settingsOnly.removedIds.length === 0 && Object.keys(patch).length === 0) {
            toast.info("No changes to save.");
            return;
          }
          for (const variantId of settingsOnly.removedIds) {
            await apiAsAdvertiser(`/advertiser/campaigns/${campaign.id}/variants/${variantId}`, {
              method: "delete",
            });
          }
          if (Object.keys(patch).length > 0) {
            await apiAsAdvertiser(`/advertiser/campaigns/${campaign.id}/settings`, {
              method: "PATCH",
              json: patch,
            });
          }
          await reloadAfterSave(campaign.id);
          toast.success("Saved. The campaign keeps running; no review needed.");
          return;
        }
        const payload = campaignPayload(status);
        const result = saved
          ? await apiAsAdvertiser<{ campaign: { id: string; status: string } }>(
              `/advertiser/campaigns/${campaign.id}`,
              { method: "put", json: payload },
            )
          : await apiAsAdvertiser<{ campaign: { id: string; status: string } }>(
              "/advertiser/campaigns",
              {
                method: "post",
                json: payload,
              },
            );
        // The route re-derives status from moderation; trust the server, and
        // pick up the variant ids it assigned.
        change({ id: result.campaign.id, status: result.campaign.status });
        await reloadAfterSave(result.campaign.id);
        if (!saved) clearStudioDraft();
        toast.success(
          live
            ? "Sent for review. The campaign pauses until the new copy is approved."
            : status === "draft"
              ? "Creative saved."
              : "Sent for review.",
        );
        void refresh();
      } catch (err) {
        const code = err instanceof ApiError ? err.status : 0;
        const message =
          code === 400
            ? "Check the fields and try again."
            : code === 401
              ? "Sign in as an advertiser to save."
              : code === 409
                ? "The campaign changed elsewhere. Reload it and try again."
                : "Could not save. Please try again.";
        toast.error(message);
      } finally {
        setBusy(false);
      }
    },
    [baseline, campaign, change, cpm, live, refresh, reloadAfterSave, saved],
  );

  // Pausing stops delivery at once without touching moderation; resuming puts
  // an approved campaign straight back in rotation. Edits still go to review.
  const setRunning = useCallback(
    async (action: "pause" | "resume") => {
      setBusy(true);
      try {
        const updated = await apiAsAdvertiser<{ status: string }>(
          `/advertiser/campaigns/${campaign.id}/${action}`,
          { method: "post" },
        );
        change({ status: updated.status });
        setSavedRows((rows) =>
          rows.map((r) => (r.id === campaign.id ? { ...r, status: updated.status } : r)),
        );
        toast.success(
          action === "pause" ? "Campaign paused. No new views are served." : "Campaign resumed.",
        );
      } catch (err) {
        toast.error(
          err instanceof ApiError && err.status === 409
            ? "Only an approved campaign can be paused or resumed."
            : "Could not update the campaign. Please try again.",
        );
      } finally {
        setBusy(false);
      }
    },
    [campaign.id, change],
  );

  const remove = useCallback(async () => {
    if (!window.confirm("Delete this creative?")) return;
    try {
      await apiAsAdvertiser(`/advertiser/campaigns/${campaign.id}`, {
        method: "delete",
      });
      const listed = await apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns");
      setSavedRows(listed);
      setCampaign(fresh());
      setBaseline(null);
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
      if (row) await openCampaign(row);
    },
    [openCampaign, savedRows],
  );

  // Opened from Campaign insights with ?campaign=<id>: wait for the list,
  // open that campaign, then drop the parameter so a reload starts clean.
  useEffect(() => {
    if (!linkedCampaign || !rowsLoaded) return;
    const row = savedRows.find((r) => r.id === linkedCampaign);
    void navigate({ to: "/advertiser", search: {}, replace: true });
    if (row) void openCampaign(row);
    else toast.error("That campaign isn't in this account.");
  }, [linkedCampaign, rowsLoaded, savedRows, openCampaign, navigate]);

  // Opened from a "campaign approved" notification: select that campaign and
  // open the top-up form for it, then drop the parameter so a reload does not
  // reopen it.
  useEffect(() => {
    if (!pay || savedRows.length === 0) return;
    const row = savedRows.find((r) => r.id === pay);
    void navigate({ to: "/advertiser", search: {}, replace: true });
    if (!row) return;
    void loadCampaign(row.id);
    requestPayment({
      id: row.id,
      name: row.name,
      budget: toMicro(row.dailyBudgetMicro) / 1_000_000,
    });
  }, [pay, savedRows, loadCampaign, navigate, requestPayment]);

  const finishAdvAuth = useCallback(async (res: AdvertiserSessionInfo, notice: string) => {
    setAdvertiserSession({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken,
    });
    setAdvPassword("");
    setAuthed(true);
    const listed = await apiAsAdvertiser<CampaignRow[]>("/advertiser/campaigns");
    setSavedRows(listed);
    setRowsLoaded(true);
    toast.success(notice);
  }, []);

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
      // Register and login are unauthenticated: they hand back the session,
      // or, with 2FA on, a short-lived challenge for the code step.
      const res = await api<AdvertiserSessionInfo | AdvertiserMfaChallenge>(path, {
        method: "post",
        json,
      });
      if ("mfaRequired" in res) {
        setAdvMfaToken(res.mfaToken);
        setAdvCode("");
        setAdvCodeError(null);
        return;
      }
      await finishAdvAuth(
        res,
        advRegistering ? "Advertiser account created." : "Signed in as advertiser.",
      );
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
  }, [advCompany, advEmail, advPassword, advRegistering, finishAdvAuth]);

  const submitAdvCode = useCallback(async () => {
    if (!advMfaToken) return;
    setAdvBusy(true);
    setAdvCodeError(null);
    try {
      const res = await api<AdvertiserSessionInfo>("/advertiser/mfa/verify", {
        method: "post",
        json: { mfaToken: advMfaToken, code: normalizeCode(advCode) },
      });
      setAdvMfaToken(null);
      setAdvCode("");
      await finishAdvAuth(res, "Signed in as advertiser.");
    } catch (err) {
      setAdvCodeError(mfaMessage(err));
      // The challenge lasts five minutes; after that only the password restarts it.
      if (err instanceof ApiError && err.body.includes("mfa_challenge_expired")) {
        setAdvMfaToken(null);
        setAdvCode("");
        toast.error("That sign-in took too long. Enter your password again.");
      }
    } finally {
      setAdvBusy(false);
    }
  }, [advCode, advMfaToken, finishAdvAuth]);

  const signOutAdvertiser = useCallback(async () => {
    if (!confirmDiscard()) return;
    // A shared machine's next advertiser should not open this one's draft.
    clearStudioDraft();
    await revokeAdvertiserSession();
    setAuthed(false);
    setSavedRows([]);
    setCampaign(fresh());
    setBaseline(null);
    setVariant(0);
  }, [confirmDiscard]);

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
        {advMfaToken ? (
          <form
            className="studio-auth"
            data-testid="advertiser-mfa-form"
            aria-busy={advBusy}
            onSubmit={(e) => {
              e.preventDefault();
              void submitAdvCode();
            }}
          >
            <ShieldCheck size={22} />
            <h2>Two-step sign-in</h2>
            <p>Enter the 6-digit code from your authenticator app.</p>
            <CodeField
              id="advertiser-mfa-code"
              value={advCode}
              onChange={setAdvCode}
              autoFocus
              invalid={Boolean(advCodeError)}
              hint="Lost your phone? A recovery code works here once."
              testId="advertiser-mfa-code"
            />
            {advCodeError && (
              <p className="auth-error" role="alert">
                {advCodeError}
              </p>
            )}
            <button
              type="submit"
              className="button primary"
              disabled={advBusy || advCode.trim().length < 6}
              data-testid="advertiser-mfa-submit"
            >
              {advBusy ? "Checking…" : "Verify and sign in"}
            </button>
            <button
              type="button"
              className="button text-button"
              onClick={() => {
                setAdvMfaToken(null);
                setAdvCode("");
                setAdvCodeError(null);
              }}
            >
              Back to password
            </button>
          </form>
        ) : (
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
              Advertiser sessions are separate from your member account. Sign in to build, target,
              and launch campaigns in the studio.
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
            <button
              type="submit"
              className="button primary"
              disabled={advBusy}
              data-testid="advertiser-auth-submit"
            >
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
        )}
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
          className="button text-button"
          aria-expanded={showSecurity}
          onClick={() => setShowSecurity((open) => !open)}
          data-testid="advertiser-security-toggle"
        >
          <ShieldCheck size={13} />
          Security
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

      {/* Brand accounts sign in separately from member accounts, so they carry
          their own two-step setting; /profile only covers the member login. */}
      {showSecurity && (
        <div className="advertiser-security">
          <TwoFactorPanel
            call={apiAsAdvertiser}
            base="/advertiser/me/mfa"
            testId="advertiser-mfa"
            note="This covers your brand sign-in. Your member account has its own, on your profile."
          />
        </div>
      )}

      <AdvertiserFunds
        cpmMicro={Math.round(cpm * 1_000_000)}
        payFor={payFor}
        onBalance={setBalanceMicro}
      />

      <div className="studio-projectbar">
        <div className="project-name">
          <input
            data-testid="campaign-name"
            aria-label="Campaign name"
            maxLength={80}
            value={campaign.name}
            onChange={(e) => change({ name: e.target.value })}
          />
          <span className={`mono ${awaitingFunds ? "amber" : ""}`} data-testid="campaign-status">
            {statusLabel}
          </span>
          {awaitingFunds ? (
            <button
              type="button"
              className="button primary small"
              data-testid="pay-to-go-live"
              onClick={() =>
                requestPayment({
                  id: campaign.id,
                  name: campaign.name,
                  budget: campaign.budget,
                })
              }
            >
              <Wallet size={13} />
              Pay to go live
            </button>
          ) : null}
          {saved && (campaign.status === "active" || campaign.status === "paused") ? (
            <button
              type="button"
              className="button secondary small"
              data-testid={campaign.status === "active" ? "pause-campaign" : "resume-campaign"}
              disabled={busy}
              onClick={() => void setRunning(campaign.status === "active" ? "pause" : "resume")}
            >
              {campaign.status === "active" ? <Pause size={13} /> : <Play size={13} />}
              {campaign.status === "active" ? "Pause" : "Resume"}
            </button>
          ) : null}
        </div>
        <div className="project-actions">
          <select
            className="select-control"
            data-testid="saved-campaign-select"
            aria-label="Saved campaign"
            disabled={previewRunning}
            value={saved ? campaign.id : ""}
            onChange={(e) => {
              // The select is controlled, so cancelling leaves the current campaign shown.
              if (confirmDiscard()) void loadCampaign(e.target.value);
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
              if (confirmDiscard()) startCampaign();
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
              <span>CPM</span>
            </div>
            <div className="bid-value mono" data-testid="bid-value">
              ${cpm.toFixed(2)}
              <span>/ 1,000 views</span>
            </div>
            <div className="bid-presets" role="group" aria-label="Bid presets">
              {BID_PRESETS_CPM_MICRO.map((micro) => {
                const dollars = micro / 1_000_000;
                return (
                  <button
                    type="button"
                    key={micro}
                    className={Math.abs(cpm - dollars) < 0.005 ? "selected" : ""}
                    disabled={dollars < floorCpm}
                    data-testid={`bid-preset-${dollars.toFixed(2)}`}
                    onClick={() => setCpm(dollars)}
                  >
                    ${dollars.toFixed(2)}
                  </button>
                );
              })}
            </div>
            <RangeStepper
              aria-label="Bid per 1,000 verified views"
              data-testid="campaign-bid-slider"
              min={floorCpm}
              max={maxCpm}
              step={0.1}
              unit="dollar"
              exact={{ prefix: "$", precision: 0.01 }}
              value={cpm}
              onChange={setCpm}
            />
            <div className="range-ends mono">
              <span>${floorCpm.toFixed(2)}</span>
              <span>${maxCpm.toFixed(2)}</span>
            </div>
            <p className="bid-note">
              <strong>${(cpm / 1000).toFixed(4)}</strong> per verified view. Higher bids win a larger
              share of views.
            </p>
          </div>
          <div className="budget-control">
            <div className="panel-header">
              <h2>Daily cap</h2>
              <span className="mono" data-testid="budget-value">
                ${campaign.budget.toLocaleString("en-US")}
              </span>
            </div>
            <p className="budget-help">The most you spend in a day.</p>
            <RangeStepper
              aria-label="Daily cap"
              data-testid="campaign-budget-slider"
              min={10}
              max={1000}
              step={10}
              unit="dollar"
              exact={{
                prefix: "$",
                precision: 1,
                min: 1,
                max: DAILY_CAP_TYPED_MAX,
              }}
              value={campaign.budget}
              onChange={(budget) => change({ budget })}
            />
            <div className="total-cap" data-testid="total-cap">
              <label className="total-cap-toggle">
                <input
                  type="checkbox"
                  data-testid="total-cap-toggle"
                  checked={campaign.totalCap !== null}
                  onChange={(e) =>
                    change({
                      totalCap: e.target.checked
                        ? Math.max(
                            campaign.budget * 7,
                            Math.ceil(campaign.spentTotal) + campaign.budget,
                          )
                        : null,
                    })
                  }
                />
                <span>
                  <b>Total cap</b>
                  <small>The most it ever spends.</small>
                </span>
              </label>
              {campaign.totalCap !== null && (
                <div className="total-cap-body">
                  <NumberField
                    className="total-cap-field"
                    prefix="$"
                    min={1}
                    max={TOTAL_CAP_TYPED_MAX}
                    step={campaign.budget}
                    anchor={0}
                    precision={1}
                    unit="dollar"
                    aria-label="Total cap in dollars"
                    data-testid="total-cap-input"
                    value={campaign.totalCap}
                    onChange={(totalCap) => change({ totalCap })}
                  />
                  <div
                    className="bid-presets total-cap-presets"
                    role="group"
                    aria-label="Total cap presets"
                  >
                    {[7, 14, 30].map((days) => (
                      <button
                        type="button"
                        key={days}
                        data-testid={`total-cap-preset-${days}`}
                        className={campaign.totalCap === campaign.budget * days ? "selected" : ""}
                        onClick={() => change({ totalCap: campaign.budget * days })}
                      >
                        {days} days
                      </button>
                    ))}
                  </div>
                  {saved && campaign.spentTotal > 0 && (
                    <p className="total-cap-note mono" data-testid="total-cap-spent">
                      {money(campaign.spentTotal)} spent so far
                    </p>
                  )}
                  {campaign.totalCap < 1 ? (
                    <p className="total-cap-warning" role="alert" data-testid="total-cap-warning">
                      Set a total cap of at least $1.00, or turn it off.
                    </p>
                  ) : campaign.totalCap <= campaign.spentTotal ? (
                    <p className="total-cap-warning" role="alert" data-testid="total-cap-warning">
                      This is at or below what the campaign has already spent, so it stops serving.
                    </p>
                  ) : campaign.totalCap < campaign.budget ? (
                    <p className="total-cap-warning" role="alert" data-testid="total-cap-warning">
                      This is below one day's cap, so the campaign can stop within a day.
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>
          <AdvancedOptions campaign={campaign} onChange={change} />
          <div className="forecast-block">
            <div className="panel-header">
              <h2>Weekly forecast</h2>
              <span>ESTIMATE</span>
            </div>
            <div className="forecast-number mono" data-testid="forecast-views">
              {forecast.viewsLow.toLocaleString()}–{forecast.viewsHigh.toLocaleString()}
              <span>verified views this week</span>
            </div>
            <dl className="forecast-math" data-testid="forecast-math">
              <div>
                <dt>Spend</dt>
                <dd>up to {money(forecast.high)}</dd>
              </div>
              <div>
                <dt>{forecast.capped ? "Limited by" : "From"}</dt>
                <dd>
                  {forecast.capped ? "your total cap" : `${money(campaign.budget)} a day × 7`}
                </dd>
              </div>
            </dl>
            <p className="forecast-low" data-testid="forecast-low">
              The low end assumes a quarter of that spend. You pay only for verified views.
            </p>
            <Segments
              id="forecast-meter"
              value={Math.min(100, ((cpm - floorCpm) / (10 - floorCpm)) * 100)}
            />
          </div>
        </aside>

        <section className="creative-workspace">
          <div className="canvas-toolbar">
            <div
              className="segmented-switch variant-tabs"
              role="group"
              aria-label="Creative variants"
            >
              {campaign.variants.map((_, i) => {
                const label = variantLabel(i);
                return (
                  <span
                    key={label}
                    className={`variant-tab ${variantIndex === i ? "selected" : ""}`}
                  >
                    <button
                      type="button"
                      data-testid={`variant-${label}`}
                      disabled={previewRunning}
                      className={variantIndex === i ? "selected" : ""}
                      aria-pressed={variantIndex === i}
                      onClick={() => setVariant(i)}
                    >
                      Variant {label}
                    </button>
                    {i > 0 && (
                      <button
                        type="button"
                        className="variant-remove"
                        data-testid={`remove-variant-${label}`}
                        aria-label={`Remove variant ${label}`}
                        title={`Remove variant ${label}`}
                        disabled={previewRunning || busy}
                        onClick={() => removeVariant(i)}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </span>
                );
              })}
              {campaign.variants.length < MAX_CAMPAIGN_VARIANTS && (
                <button
                  type="button"
                  className="variant-add"
                  data-testid="add-variant"
                  disabled={previewRunning || busy}
                  onClick={addVariant}
                >
                  <Plus size={12} />
                  Add variant
                </button>
              )}
            </div>
          </div>

          <CreativeFields
            creative={creative}
            onChange={edit}
            link={campaign.url}
            onLinkChange={(url) => change({ url })}
            logo={campaign.logo}
            onLogoChange={(logo) => change({ logo })}
          />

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
            variantIndex={variantIndex}
            previewAlways
            showPopup={false}
            onActivity={setPreviewRunning}
          />

          <div className="studio-copy-counts">
            <span>
              Headline{" "}
              <b className="mono" data-testid="headline-character-count">
                {creative.headline.length}/{AD_COPY_LIMITS.HEADLINE_MAX}
              </b>
            </span>
            <span>
              Description{" "}
              <b className="mono" data-testid="description-character-count">
                {creative.description.length}/{AD_COPY_LIMITS.BODY_MAX}
              </b>
            </span>
            <span>
              CTA{" "}
              <b className="mono">
                {creative.cta.length}/{AD_COPY_LIMITS.CTA_MAX}
              </b>
            </span>
          </div>

          <div className="studio-bottom-note">
            <span>Creative variants · No traffic assignment</span>
            <span>Preview only · Not billed</span>
          </div>
        </section>
      </div>
    </div>
  );
}
