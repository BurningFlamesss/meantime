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
 *  - ads are text-only and labelled, with a http(s)-only CTA;
 *  - everything fails silent — an unavailable API leaves placeholders ("—");
 *  - no new permissions, no remote assets, no analytics.
 */
import type { Insight, PrefetchedAd, TransparencyLogEntry, UserBalance } from "@meantime/shared";
import { WEB_BASE, apiFetch } from "../../lib/api-client";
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
  type ContentMode,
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

async function mountInsight(
  slot: HTMLElement,
  settings: ExtensionSettings,
  site: SupportedSite,
): Promise<void> {
  const res = (await chrome.runtime
    .sendMessage({ type: "get_insight" })
    .catch(() => null)) as { insight?: Insight | null } | null;
  const insight = res?.insight ?? null;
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
    // The transparency log powers the lifetime counts: a verified view is an
    // eligible impression (>= 5,000 ms cumulative active viewport time).
    const [balanceRes, log] = await Promise.all([
      apiFetch<UserBalance>("/me/balance").catch(() => null),
      apiFetch<TransparencyLogEntry[]>("/me/impressions").catch(() => null),
    ]);
    const res = await fetchBalance(async () => {
      if (!balanceRes) throw new Error("unavailable");
      const eligible = (log ?? []).filter((entry) => entry.eligible);
      return {
        balanceMicro: balanceRes.availableMicro,
        verifiedViews: eligible.length,
        // Verified views each held the ad for the full MIN_VIEWABLE_MS.
        timeReclaimedSeconds: eligible.length * 5,
      };
    });
    statBalance.textContent = money(res?.balanceMicro ?? null, 3);
    const views = res?.verifiedViews ?? null;
    verifiedViews.textContent =
      views === null ? `${formatCount(null)} verified views` : `${formatCount(views)} verified views`;
    timeReclaimed.textContent = `Reclaimed ${formatReclaimed(res?.timeReclaimedSeconds ?? null)}`;
  } catch {
    // Signed out or API unreachable: placeholders stay.
    statBalance.textContent = "—";
  }
}

/** Depiction lens: the content modes plus an explicit "off" preview. */
type DepictionMode = ContentMode | "off";

function renderSlots(settings: ExtensionSettings, site: SupportedSite): void {
  destroyWidgets();
  const thinkingSlot = el<HTMLElement>("thinking-slot");
  const composerSlot = el<HTMLElement>("composer-slot");
  const slot = settings.placement === "above_composer" ? composerSlot : thinkingSlot;
  // `off` renders neither. `insights_only` skips the ad, like the content
  // script would when prefetch returns nothing.
  const mode = currentContentMode();
  if (mode === "off") return;
  if (mode !== "insights_only") mountAd(slot, settings, site);
  if (mode !== "ads_only") void mountInsight(slot, settings, site);
}

const CONTENT_MODES: string[] = ["ads_in_insights", "ads_only", "insights_only", "off"];

function currentContentMode(): DepictionMode {
  const checked = document.querySelector<HTMLInputElement>('input[name="contentMode"]:checked');
  const value = checked?.value as DepictionMode | undefined;
  return value !== undefined && CONTENT_MODES.includes(value) ? value : "ads_in_insights";
}

async function init(): Promise<void> {
  const settings = await getSettings();
  const model = initialModel(settings);
  const site: SupportedSite = SUPPORTED_SITES.includes(model.site) ? model.site : "ChatGPT";
  const powerLabel_ = el<HTMLElement>("power-label");

  el<HTMLElement>("site-label").textContent = site;
  el<HTMLElement>("mode-label").textContent = currentContentMode();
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
  syncRadios("placement", async (value) => {
    await applyControlPatch({ placement: value as ExtensionSettings["placement"] });
    renderSlots(await getSettings(), site);
  });
  syncRadios("contentMode", (value) => {
    el<HTMLElement>("mode-label").textContent = value;
    // renderSlots itself renders nothing for "off" — destroyWidgets() runs first.
    renderSlots(settings, site);
  });

  const themeSelect = el<HTMLSelectElement>("theme");
  themeSelect.value = settings.theme;
  themeSelect.addEventListener("change", async () => {
    await applyControlPatch({ theme: themeSelect.value as ExtensionSettings["theme"] });
    renderSlots(await getSettings(), site);
  });

  // Storage changes made in the real popup should reflect here too.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (STORAGE_KEYS.SETTINGS in changes) {
      void getSettings().then((next) => renderSlots(next, site));
    }
  });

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
