import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  INTEREST_CATEGORIES,
  type ExperienceActivity,
  type ExperienceInsight,
  type ExperienceState,
  type RewardMilestoneView,
} from "@meantime/shared";
import { toast } from "sonner";
import { ApiError, api, clearToken, getToken } from "../lib/api";
import { PLATFORM_ID_BY_LABEL, PLATFORM_LABEL_BY_ID } from "./content";

export interface ProfileView {
  email: string;
  name: string;
  /** The saved display name, or null when the name is derived from the email. */
  display_name: string | null;
  initials: string;
  avatar: string | null;
  email_verified: boolean;
  member_since: number;
  /** Milli-dollars: 1/1000 of a dollar. Display helper divides by 1000. */
  balance_mills: number;
  referral_earned_mills: number;
  views: number;
  seconds: number;
  interests: string[];
  discovered: Record<string, number>;
  referral_code: string;
  referrals: {
    id: string;
    name: string;
    verified_mills: number;
    claimed: boolean;
    sample: boolean;
    joined_at: number;
  }[];
  extension: {
    enabled: boolean;
    mode: "ads" | "insights";
    placement: "thinking_indicator" | "above_composer";
    display_mode: "wait_time_only" | "persist_until_5s";
    platforms: string[];
  };
  claims: Record<
    string,
    { step: number; status: string; shippingCountry: string | null; hasShippingAddress: boolean }
  >;
  reads: string[];
  bookmarks: string[];
  upvotes: string[];
  transactions: {
    id: string;
    kind: "referral" | "payout" | "task";
    amount_mills: number;
    date: number;
    method?: string;
    status?: string;
  }[];
  payout_method: string;
  payout_destinations: Record<
    string,
    { label: string; holder?: string; bank?: string; last4?: string; address?: string }
  >;
  payouts: {
    id: string;
    amount_mills: number;
    method: string;
    status: string;
    requested_at: number;
  }[];
  events: EventView[];
}

export interface InsightView {
  id: string;
  title: string;
  introduction: string;
  body: string;
  topic: string;
  seconds: number;
  author: string;
  source: string | null;
  visual: "ai" | "systems" | "hardware" | "math" | "startup" | "decode";
  likes: number;
  sourceType: string;
}

export function toInsightView(i: ExperienceInsight): InsightView {
  return {
    id: i.id,
    title: i.title,
    introduction: i.introduction,
    body: i.body,
    topic: i.topic,
    seconds: i.seconds,
    author: i.author,
    source: i.source,
    visual: i.visual,
    likes: i.likes,
    sourceType: i.sourceType,
  };
}

export interface EventView {
  id: string;
  at: number;
  title: string;
  status: string;
  watched_seconds: number;
  required_seconds: number;
  amount_mills: number;
  kind: "ad" | "insight";
  platform: string;
  variant: string;
  country: string;
  slot: number;
  sample: boolean;
}

export interface CampaignView {
  id: string;
  name: string;
  status: string;
  updated_at: string;
  variants: { id: string; label: string; headline: string; description: string; cta: string }[];
  topics: string[];
  /** Dollars for display, converted from the server's micro-dollar bid. */
  bid: number;
  budget: number;
  url: string;
  /** Campaign logo shared by every variant; null shows the monogram. */
  logo: string | null;
  duration_seconds: number;
  countries: string[];
}

/** A milestone with the user's progress toward it, in verified ad earnings. */
export type MilestoneView = RewardMilestoneView;

export interface RewardsState {
  verifiedViews: number;
  earnedMicro: number;
  milestones: MilestoneView[];
}

export interface SubmissionView {
  id: string;
  title: string;
  topic: string;
  status: string;
}

export interface AppState {
  profile: ProfileView;
  insights: InsightView[];
  submissions: SubmissionView[];
  campaigns: CampaignView[];
  events: EventView[];
  activity: ExperienceActivity;
  rewards: RewardsState;
  raw: ExperienceState;
}

const Store = createContext<{
  state: AppState | null;
  error: boolean;
  loading: boolean;
  signedIn: boolean;
  refresh: () => Promise<void>;
  action: (path: string, payload?: unknown, method?: string) => Promise<Record<string, unknown>>;
  saveSettings: (values: {
    enabled?: boolean;
    mode?: "ads" | "insights";
    placement?: "thinking_indicator" | "above_composer";
    display_mode?: "wait_time_only" | "persist_until_5s";
    platforms?: string[];
  }) => Promise<void>;
  signOut: () => void;
} | null>(null);

function labelFor(categoryId: string): string {
  return INTEREST_CATEGORIES.find((c) => c.id === categoryId)?.label ?? categoryId;
}

function initialsFor(nameOrEmail: string): string {
  const local = nameOrEmail.split("@")[0] ?? "mt";
  const parts = local.split(/[\s._-]/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

function mapState(
  raw: ExperienceState,
  rewards: RewardsState,
): AppState {
  const p = raw.profile;
  return {
    raw,
    rewards,
    // Older APIs omit it; the charts then show their empty state.
    activity: raw.activity ?? { daily: [], hourly7: [], hourly30: [] },
    profile: {
      email: p.email,
      name: p.displayName ?? p.email.split("@")[0] ?? "MeanTime member",
      display_name: p.displayName,
      initials: initialsFor(p.displayName ?? p.email),
      // Older APIs omit these; treat the account as unverified with no photo.
      avatar: p.avatar ?? null,
      email_verified: p.emailVerified ?? false,
      member_since: p.memberSince ?? 0,
      balance_mills: Math.round(p.availableMicro / 1000),
      referral_earned_mills: Math.round(p.referralEarnedMicro / 1000),
      views: p.views,
      seconds: p.seconds,
      interests: p.interests.map(labelFor),
      discovered: Object.fromEntries(p.discovered.map((d) => [labelFor(d.categoryId), d.confidence])),
      referral_code: p.referralCode,
      referrals: p.referrals.map((r) => ({
        id: r.id,
        name: r.name,
        verified_mills: Math.round(r.verifiedMicro / 1000),
        claimed: r.claimed,
        sample: false,
        joined_at: r.joinedAt,
      })),
      extension: {
        enabled: p.extension.enabled,
        mode: p.extension.mode,
        placement: p.extension.placement,
        display_mode: p.extension.displayMode,
        platforms: p.extension.platforms.map((id) => PLATFORM_LABEL_BY_ID[id] ?? id),
      },
      claims: p.claims,
      reads: p.reads,
      bookmarks: p.bookmarks,
      upvotes: p.upvotes,
      transactions: p.transactions.map((t) => ({
        id: t.id,
        kind: t.kind,
        amount_mills: Math.round(t.amountMicro / 1000),
        date: t.date,
        method: t.method,
        status: t.status,
      })),
      payout_method: p.payoutMethod,
      payout_destinations: p.payoutDestinations,
      payouts: p.payouts.map((row) => ({
        id: row.id,
        amount_mills: Math.round(row.amountMicro / 1000),
        method: row.method,
        status: row.status,
        requested_at: row.requestedAt,
      })),
      events: [],
    },
    insights: raw.insights.map(toInsightView),
    submissions: raw.submissions.map((s) => ({
      id: s.id,
      title: s.title,
      topic: s.topic,
      status: s.status,
    })),
    campaigns: raw.previewCampaigns.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      updated_at: new Date(c.createdAt).toISOString(),
      variants: c.variants,
      topics: c.topics,
      bid: c.bidMicro / 1_000_000,
      budget: c.budgetMicro / 1_000_000,
      url: c.url,
      logo: c.logo,
      duration_seconds: c.durationSeconds,
      countries: c.countries,
    })),
    events: raw.events.map((e) => ({
      id: e.id,
      at: e.at,
      title: e.title,
      status: e.status,
      watched_seconds: e.watchedSeconds,
      required_seconds: e.requiredSeconds,
      // Fractional on purpose: a $2.50 CPM view pays the user 1.375 mills.
      amount_mills: e.amountMicro / 1000,
      kind: e.kind,
      platform: e.platform,
      variant: e.variant,
      country: e.country,
      slot: e.slot,
      sample: false,
    })),
  };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(false);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setSignedIn(false);
      setState(null);
      setLoading(false);
      setError(false);
      return;
    }
    setSignedIn(true);
    try {
      const [raw, rewards] = await Promise.all([
        api<ExperienceState>("/me/state"),
        api<RewardsState>("/me/rewards"),
      ]);
      setState(mapState(raw, rewards));
      setError(false);
    } catch (err) {
      // A stored token that no longer maps to a live account (expired,
      // revoked, or the database was reset) must behave like a signed-out
      // session. Leaving `signedIn` true with a null state made every
      // protected page bail out to an empty <main>.
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        clearToken();
        setSignedIn(false);
        setState(null);
        setError(false);
      } else {
        setError(true);
        setState(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const action = useCallback(
    async (path: string, payload: unknown = {}, method = "post") => {
      try {
        const data = await api<Record<string, unknown>>(path, { method, json: payload });
        await refresh();
        return data;
      } catch (err) {
        const message =
          err instanceof Error && err.message.includes("409")
            ? "That action is not available yet."
            : err instanceof Error && err.message.includes("401")
              ? "Sign in again to continue."
              : "Could not save. Please try again.";
        toast.error(message);
        throw err;
      }
    },
    [refresh],
  );

  const saveSettings = useCallback(
    async (values: {
      enabled?: boolean;
      mode?: "ads" | "insights";
      placement?: "thinking_indicator" | "above_composer";
      display_mode?: "wait_time_only" | "persist_until_5s";
      platforms?: string[];
    }) => {
      const payload: Record<string, unknown> = {};
      if (values.enabled !== undefined) payload.enabled = values.enabled;
      if (values.mode) payload.mode = values.mode;
      if (values.placement) payload.placement = values.placement;
      if (values.display_mode) payload.displayMode = values.display_mode;
      if (values.platforms) {
        payload.platforms = values.platforms
          .map((label) => PLATFORM_ID_BY_LABEL[label])
          .filter((id): id is NonNullable<typeof id> => Boolean(id));
      }
      await action("/me/extension-settings", payload, "put");
    },
    [action],
  );

  const signOut = useCallback(() => {
    clearToken();
    setState(null);
    setSignedIn(false);
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ state, error, loading, signedIn, refresh, action, saveSettings, signOut }),
    [state, error, loading, signedIn, refresh, action, saveSettings, signOut],
  );
  return <Store.Provider value={value}>{children}</Store.Provider>;
}

export function useStore() {
  const ctx = useContext(Store);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}

/** Milli-dollars → the reference UI's dollar string. */
/**
 * Truncates, never rounds: a $4.999 balance must not read "$5.00" beside a
 * locked $5.00 payout. Mill-precise views (ledger, payouts) pass digits = 3.
 */
export function money(mills: number, digits = 2): string {
  // Integer micro-dollars, so sub-mill CPM earnings ($0.0013) still show.
  const places = Math.min(6, Math.max(0, digits));
  const micro = Math.round(mills * 1000);
  const step = 10 ** (6 - places);
  const kept = Math.trunc(micro / step) * step;
  return `$${(kept / 1_000_000).toFixed(places)}`;
}

export { PLATFORM_ID_BY_LABEL };
