import type { DisplayMode, Insight, Placement, ThemePreference } from "@meantime/shared";
import {
  INSIGHT_BADGE_LABEL,
  PLATFORM_LABELS,
  SPONSORED_INSIGHT_BADGE_LABEL,
  type ContentMode,
} from "@meantime/shared/pill";
import {
  DEFAULT_SETTINGS,
  PAUSE_INDEFINITE,
  pauseState,
  saveSettings,
  type ExtensionSettings,
  type PauseState,
} from "./storage";

/** AI sites the content script adapts, named as the popup names them. */
export const SUPPORTED_SITES = Object.values(PLATFORM_LABELS);
export type SupportedSite = string;

/** The same two modes as the popup; see `ExtensionSettings.contentMode`. */
export type { ContentMode };

/** Counts the extension page depicts. Money stays integer micro-dollars. */
export interface ExtensionBalanceResponse {
  balanceMicro: number | null;
  verifiedViews: number | null;
  timeReclaimedSeconds: number | null;
}

export interface ExtensionInsightResponse {
  insight: Insight | null;
}

/** Null when signed out; all-null fields when signed in but the fetch failed. */
export async function fetchBalance(request: () => Promise<ExtensionBalanceResponse>): Promise<ExtensionBalanceResponse | null> {
  return (await request().catch(() => null)) ?? {
    balanceMicro: null,
    verifiedViews: null,
    timeReclaimedSeconds: null,
  };
}

/** Everything the extension-popup depiction renders. */
export interface ExtensionPageModel {
  tab: "overview" | "settings";
  enabled: boolean;
  /** Why ads are not showing, if they are not; see `pauseState`. */
  paused: PauseState;
  /** True while an ad or insight card is on screen; the controls render disabled. */
  running: boolean;
  contentMode: ContentMode;
  placement: Placement;
  displayMode: DisplayMode;
  theme: ThemePreference;
  maxAdDurationSec: number;
  balanceMicro: number | null;
  verifiedViews: number | null;
  timeReclaimedSeconds: number | null;
  site: SupportedSite;
}

export function initialModel(settings: ExtensionSettings = DEFAULT_SETTINGS): ExtensionPageModel {
  return {
    tab: "overview",
    enabled: settings.enabled,
    paused: pauseState(settings),
    running: false,
    contentMode: settings.contentMode,
    placement: settings.placement,
    displayMode: settings.displayMode,
    theme: settings.theme,
    maxAdDurationSec: settings.maxAdDurationSec,
    balanceMicro: null,
    verifiedViews: null,
    timeReclaimedSeconds: null,
    site: "ChatGPT",
  };
}

// ---------------------------------------------------------------------------
// Money and copy
// ---------------------------------------------------------------------------

/**
 * Money is integer micro-dollars ($1 = 1_000_000) throughout the product, never
 * floats. The reference demo divided by 1,000 ("mills"); that semantic is
 * intentionally not carried over. This formats for display only.
 */
export function money(micro: number | null, digits = 2): string {
  if (micro === null || !Number.isFinite(micro)) return "—";
  const places = Math.max(0, Math.min(6, Math.trunc(digits)));
  return `$${(micro / 1_000_000).toFixed(places)}`;
}

export function formatCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return String(Math.max(0, Math.trunc(value)));
}

/** Whole hours and leftover minutes: 7_560 s -> "2h 6m". */
export function formatReclaimed(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const whole = Math.trunc(seconds);
  return `${Math.floor(whole / 3600)}h ${Math.floor((whole % 3600) / 60)}m`;
}

export function powerLabel(enabled: boolean): string {
  return enabled ? "Making time count" : "Taking a pause";
}

export function pauseDetail(state: PauseState): string {
  if (!state.paused) return "";
  if (state.untilRestart) return "No ads will show until you restart the browser.";
  if (state.indefinite || state.resumesAt >= PAUSE_INDEFINITE) {
    return "No ads will show and nothing new will be earned.";
  }
  const minutes = Math.max(1, Math.ceil((state.resumesAt - Date.now()) / 60_000));
  return `Resumes in ~${minutes} min.`;
}

export function insightKicker(sourceType: Insight["sourceType"]): string {
  // The same badge the in-page tip pill shows.
  return sourceType === "advertiser" ? SPONSORED_INSIGHT_BADGE_LABEL : INSIGHT_BADGE_LABEL;
}

/** Only http(s) destinations are ever handed to an anchor. */
export function safeDestination(url: string | null | undefined): string | null {
  const trimmed = url?.trim() ?? "";
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/**
 * Persist one control change. Validation lives here, not only in the DOM, so
 * stored settings can never drift outside the shared enums or the ad-time
 * range the content script expects.
 */
export async function applyControlPatch(
  patch: Partial<
    Pick<
      ExtensionPageModel,
      "enabled" | "contentMode" | "placement" | "displayMode" | "theme" | "maxAdDurationSec"
    >
  >,
): Promise<void> {
  const next: Partial<ExtensionSettings> = {};
  if (typeof patch.enabled === "boolean") next.enabled = patch.enabled;
  if (patch.contentMode === "ads" || patch.contentMode === "insights") {
    next.contentMode = patch.contentMode;
  }
  if (patch.placement === "thinking_indicator" || patch.placement === "above_composer") {
    next.placement = patch.placement;
  }
  if (patch.displayMode === "wait_time_only" || patch.displayMode === "persist_until_5s") {
    next.displayMode = patch.displayMode;
  }
  if (patch.theme === "auto" || patch.theme === "light" || patch.theme === "dark") {
    next.theme = patch.theme;
  }
  const seconds = patch.maxAdDurationSec;
  if (typeof seconds === "number" && Number.isInteger(seconds) && seconds >= 2 && seconds <= 15) {
    next.maxAdDurationSec = seconds;
  }
  await saveSettings(next);
}

// ---------------------------------------------------------------------------
// Ad slot copy — mirrors the in-page widget so the depiction is recognisable
// ---------------------------------------------------------------------------

export type AdSlotAction = "open" | "hide" | "snooze";

/** What the ad slot in the depiction offers. Ad enabled -> Open; paused -> Hide. */
export function adSlotCopy(paused: boolean): { kicker: string; cta: string; action: AdSlotAction } {
  return paused
    ? { kicker: "Ad slot · paused", cta: "Hide", action: "hide" }
    : { kicker: "Ad slot · preview", cta: "Open", action: "open" };
}

/**
 * The depiction's ad slot. Live values come from the widget (`AdWidget`); this
 * is only the neutral copy shown before the first prompt, so the preview never
 * asserts an advertiser that is not really there.
 */
export const AD_PLACEHOLDER = {
  label: "Ad",
  kicker: "Ad · MeanTime",
  headline: "Turn every AI pause into earnings.",
  description: "A small labelled text ad appears here while your AI is thinking. Your prompts stay private.",
} as const;

// ---------------------------------------------------------------------------
// Insight card — same shape as `InsightWidget` in the content script
// ---------------------------------------------------------------------------

export interface InsightCard {
  kicker: string;
  title: string;
  intro: string;
  ctaLabel: string;
  /** Sanitised http(s) URL, or null when the card has no usable link. */
  href: string | null;
  insightId: string | null;
}

export function toInsightCard(insight: Insight | null): InsightCard | null {
  if (!insight) return null;
  const href = safeDestination(insight.destinationUrl);
  return {
    kicker: insightKicker(insight.sourceType),
    title: insight.title,
    intro: insight.introduction,
    ctaLabel: insight.ctaLabel ?? (href ? "Read more" : ""),
    href,
    insightId: href ? insight.id : null,
  };
}

/**
 * One pill at a time: in "ads" mode a tip only stands in when no ad is
 * available, so the depiction never shows the two together.
 */
export function hasInsightCard(mode: ContentMode, adAvailable: boolean, insight: InsightCard | null): boolean {
  return insight !== null && (mode === "insights" || !adAvailable);
}
