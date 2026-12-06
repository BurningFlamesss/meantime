/**
 * Extension-route depiction entrypoint.
 *
 * Reference: ui/frontend/src/pages/Extension.jsx (and the chat/ components it
 * composes). The web app renders the same scene at /extension; this page is
 * the extension-side counterpart: a documentation surface showing exactly what
 * the MV3 extension does on a host page — the labelled ad slot and the insight
 * card, rendered by the very same widget classes the content script uses —
 * next to live popup controls backed by real stored settings.
 *
 * Rules this page keeps:
 *  - no prompt text is ever read, stored, or transmitted (the chat turns are
 *    static, written by hand, and never inspected);
 *  - ads are labelled text (plus an optional checked logo), with a http(s)-only CTA;
 *  - everything fails silent — an unavailable API leaves placeholders ("—");
 *  - no new permissions, no remote assets, no analytics.
 */
import type { Insight, ImpressionSummary, PrefetchedAd, UserBalance } from "@meantime/shared";
import { WEB_BASE, apiFetch } from "../../lib/api-client";
import { CONTENT_MODE_COPY, DISPLAY_MODE_COPY } from "@meantime/shared/pill";
import { STORAGE_KEYS, getSettings, pauseState, type ExtensionSettings } from "../../lib/storage";
import { resolveWidgetTheme } from "../../lib/theme";
import { AdWidget, type WidgetCallbacks } from "../../lib/ad-widget";
import { InsightWidget } from "../../lib/insight-widget";
import type { MountTarget } from "../../lib/adapters/base";
import {
  AD_PLACEHOLDER,
  SUPPORTED_SITES,
  fetchBalance,
  formatCount,
  formatReclaimed,
  initialModel,
  money,
  pauseDetail,
  powerLabel,
  applyControlPatch,
  type ExtensionPageModel,
  type SupportedSite,
} from "../../lib/extension-page";

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`depiction: missing #${id}`);
  return found as T;
};

/** Current widget instances so re-renders can tear the old ones down. */
let adWidget: AdWidget | null = null;
let insightWidget: InsightWidget | null = null;

function destroyWidgets(): void {
  adWidget?.destroy(false);
  adWidget = null;
  insightWidget?.destroy();
  insightWidget = null;
}

/**
 * Neutral placeholder ad, built on `PrefetchedAd` so the *real* AdWidget class
 * renders it — same closed Shadow DOM, same label, same controls. The lease
 * fields are inert here: no impression is reported because the widget's
 * callbacks are all no-ops and `mount` never leaves the depiction page.
 */
const PLACEHOLDER_AD: PrefetchedAd = {
  adId: "depiction-placeholder",
  campaignId: "depiction",
  variantId: null,
  leaseId: "depiction",
  leaseToken: "depiction.preview",
  issuedAt: 0,
  expiresAt: 0,
  // Server-authoritative shape: string micro-dollars. 0 — nothing is earned
  // from a preview.
  cpiMicro: "0",
  durationSec: 5,
  headline: AD_PLACEHOLDER.headline,
  bodyText: AD_PLACEHOLDER.description,
  ctaText: "Learn more",
  targetUrl: "https://example.com",
  targetPlatforms: [],
  frequencyCap: { maxPerDay: 0, cooldownSec: 0 },
};

const NO_OP_CALLBACKS: WidgetCallbacks = {
  onDismiss: () => undefined,
  onEarned: () => undefined,
  onClickCta: () => undefined,
};

function mountAd(slot: HTMLElement, settings: ExtensionSettings, site: SupportedSite): void {
  adWidget = new AdWidget(PLACEHOLDER_AD, NO_OP_CALLBACKS, resolveWidgetTheme(settings.theme));
  const target: MountTarget = { element: slot, position: "append" };
  adWidget.mount(target, settings.placement, resolveWidgetTheme(settings.theme), site);
}

/** Bumped on every render so a late insight reply cannot mount a second pill. */
let renderGeneration = 0;

async function mountInsight(
  slot: HTMLElement,
  settings: ExtensionSettings,
  site: SupportedSite,
): Promise<void> {
  const generation = renderGeneration;
  const res = (await chrome.runtime
    .sendMessage({ type: "get_insight" })
    .catch(() => null)) as { insight?: Insight | null } | null;
  const insight = res?.insight ?? null;
  if (generation !== renderGeneration) return;
  if (!insight) return; // No insight available: fail silent, show nothing.
  insightWidget = new InsightWidget(
    insight,
    {
      onDismiss: () => undefined,
      onClickCta: () => undefined,
    },
    resolveWidgetTheme(settings.theme),
  );
  const target: MountTarget = { element: slot, position: "append" };
  insightWidget.mount(target, settings.placement, site);
}

async function loadBalance(model: ExtensionPageModel): Promise<void> {
  const statBalance = el<HTMLElement>("stat-balance");
  const verifiedViews = el<HTMLElement>("verified-views");
  const timeReclaimed = el<HTMLElement>("time-reclaimed");
  try {
    // Lifetime counts come from the server's summary: the transparency log
    // stops at 100 rows, and each ad sets its own required view time.
    const [balanceRes, summary] = await Promise.all([
      apiFetch<UserBalance>("/me/balance").catch(() => null),
      apiFetch<ImpressionSummary>("/me/impressions/summary").catch(() => null),
    ]);
    const res = await fetchBalance(async () => {
      if (!balanceRes) throw new Error("unavailable");
      return {
        balanceMicro: balanceRes.availableMicro,
        verifiedViews: summary?.verifiedViews ?? null,
        timeReclaimedSeconds: summary?.verifiedSeconds ?? null,
      };
    });
    statBalance.textContent = money(res?.balanceMicro ?? null, 4);
    const views = res?.verifiedViews ?? null;
    verifiedViews.textContent =
      views === null ? `${formatCount(null)} verified views` : `${formatCount(views)} verified views`;
    timeReclaimed.textContent = `Reclaimed ${formatReclaimed(res?.timeReclaimedSeconds ?? null)}`;
  } catch {
    // Signed out or API unreachable: placeholders stay.
    statBalance.textContent = "—";
  }
}

/**
 * One pill at a time, as on a real site: "ads" mounts the ad pill, and
 * "insights" mounts a tip (or nothing, failing silent, when none is served).
 */
function renderSlots(settings: ExtensionSettings, site: SupportedSite): void {
  renderGeneration += 1;
  destroyWidgets();
  const thinkingSlot = el<HTMLElement>("thinking-slot");
  const composerSlot = el<HTMLElement>("composer-slot");
  const slot = settings.placement === "above_composer" ? composerSlot : thinkingSlot;
  if (settings.contentMode === "insights") void mountInsight(slot, settings, site);
  else mountAd(slot, settings, site);
}

/** Mirror stored settings onto the replica's controls. */
function renderControls(settings: ExtensionSettings): void {
  const check = (name: string, value: string) => {
    document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((input) => {
      input.checked = input.value === value;
    });
  };
  check("contentMode", settings.contentMode);
  check("displayMode", settings.displayMode);
  check("placement", settings.placement);
  el<HTMLSelectElement>("theme").value = settings.theme;
  el<HTMLElement>("mode-label").textContent = CONTENT_MODE_COPY[settings.contentMode].label;
  document.querySelectorAll<HTMLElement>("[data-ads-only]").forEach((group) => {
    group.hidden = settings.contentMode === "insights";
  });
}

async function init(): Promise<void> {
  const settings = await getSettings();
  const model = initialModel(settings);
  const site: SupportedSite = SUPPORTED_SITES.includes(model.site) ? model.site : "ChatGPT";
  const powerLabel_ = el<HTMLElement>("power-label");

  el<HTMLElement>("site-label").textContent = site;
  document.querySelectorAll<HTMLElement>("[data-content-label]").forEach((node) => {
    const copy = CONTENT_MODE_COPY[node.dataset.contentLabel === "insights" ? "insights" : "ads"];
    node.textContent = copy.label;
    node.closest("label")?.setAttribute("title", copy.description);
  });
  document.querySelectorAll<HTMLElement>("[data-mode-label]").forEach((node) => {
    const copy =
      DISPLAY_MODE_COPY[node.dataset.modeLabel === "wait_time_only" ? "wait_time_only" : "persist_until_5s"];
    node.textContent = copy.label;
    node.closest("label")?.setAttribute("title", copy.description);
  });
  powerLabel_.textContent = powerLabel(model.enabled);

  const paused = pauseState(settings);
  if (paused.paused) {
    const detail = document.createElement("p");
    detail.textContent = pauseDetail(paused);
    detail.className = "mono";
    detail.style.fontSize = "10px";
    detail.style.margin = "4px 0 0";
    powerLabel_.append(detail);
  }

  // Wire controls to real storage (validated by applyControlPatch).
  const syncRadios = (name: string, apply: (value: string) => void) => {
    document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((input) => {
      input.addEventListener("change", () => apply(input.value));
    });
  };
  // Saves go through storage; the onChanged listener below re-renders, so a
  // change made here or in the real popup lands the same way.
  syncRadios("placement", (value) => {
    void applyControlPatch({ placement: value as ExtensionSettings["placement"] });
  });
  syncRadios("contentMode", (value) => {
    void applyControlPatch({ contentMode: value === "insights" ? "insights" : "ads" });
  });
  syncRadios("displayMode", (value) => {
    void applyControlPatch({ displayMode: value as ExtensionSettings["displayMode"] });
  });

  const themeSelect = el<HTMLSelectElement>("theme");
  themeSelect.addEventListener("change", () => {
    void applyControlPatch({ theme: themeSelect.value as ExtensionSettings["theme"] });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (STORAGE_KEYS.SETTINGS in changes) {
      void getSettings().then((next) => {
        renderControls(next);
        renderSlots(next, site);
      });
    }
  });

  renderControls(settings);
  renderSlots(settings, site);
  void loadBalance(model);
  const footerNote = document.querySelector<HTMLElement>(".footnote");
  if (footerNote) {
    const link = document.createElement("a");
    link.href = `${WEB_BASE}/extension`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open the full /extension page in the web app";
    footerNote.append(link);
  }
}

void init();
