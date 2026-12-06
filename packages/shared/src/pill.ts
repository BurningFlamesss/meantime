import type { PlatformId } from "./constants.js";
import type { DisplayMode } from "./types.js";

/**
 * One ad pill, two renderers. The extension injects PILL_CSS into a closed
 * shadow root; the web app injects the same string globally so the landing
 * page, the /extension preview and the admin review show exactly what a user
 * sees on ChatGPT, Claude, Gemini, Grok and DeepSeek.
 *
 * Every selector is scoped under `.mt-wrap` and every state lives on that root
 * (`data-theme`, `data-placement`, `data-menu`), never on `:host`, so the same
 * rules work inside and outside a shadow root. Colours are custom properties
 * on the root; emerald is reserved for the view-progress bar and the CTA text.
 */
export const PILL_CSS = `
.mt-wrap {
  --mt-surface: #15171af2;
  --mt-menu-surface: #1b1e22;
  --mt-line: #ffffff14;
  --mt-ink: #e6e8eb;
  --mt-muted: #8b939c;
  --mt-accent: #10b981;
  --mt-track: #ffffff0f;
  --mt-hover: #ffffff0f;
  --mt-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
  --mt-tile: #ffffff0d;
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 52px;
  padding: 7px 6px 7px 8px;
  border: 1px solid var(--mt-line);
  border-radius: 12px;
  background: var(--mt-surface);
  color: var(--mt-ink);
  box-shadow: var(--mt-shadow);
  font-family: inherit;
  font-size: 13px;
  font-style: normal;
  font-weight: 400;
  line-height: 18px;
  letter-spacing: normal;
  text-align: left;
  text-transform: none;
  -webkit-font-smoothing: antialiased;
  isolation: isolate;
  transition: opacity .3s ease;
}
.mt-wrap[data-theme="light"] {
  --mt-surface: #ffffff;
  --mt-menu-surface: #ffffff;
  --mt-line: #0000001a;
  --mt-ink: #1f2328;
  /* #8b939c is under 3:1 on white; this keeps the body copy readable. */
  --mt-muted: #59636e;
  /* #10b981 is 2.5:1 on white; #047857 passes AA for the 12px CTA. */
  --mt-accent: #047857;
  --mt-track: #0000000d;
  --mt-hover: #0000000a;
  --mt-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
  --mt-tile: #0000000a;
}
.mt-wrap *, .mt-wrap *::before, .mt-wrap *::after { box-sizing: border-box; }
.mt-wrap p { margin: 0; }

/* Every placement spans its container: the conversation column in the
   thinking bubble, the composer's width above the prompt box, the frame in a
   web preview. One width rule keeps the pill identical everywhere. */
.mt-wrap[data-placement="thinking_indicator"] { width: 100%; }
/* Above the prompt box the host is a zero-height overlay on the composer, so
   the pill floats 8px above it and nothing on the page moves. */
.mt-wrap[data-placement="above_composer"] {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 8px;
  width: auto;
  pointer-events: auto;
}
.mt-wrap[data-placement="preview"] { width: 100%; }

/* Brand tile: the advertiser's logo (a validated raster data URL), or a
   monogram of the destination host when there is none or it fails to load. */
.mt-logo {
  flex: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  overflow: hidden;
  border: 1px solid var(--mt-line);
  border-radius: 9px;
  background: var(--mt-tile);
  color: var(--mt-ink);
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  text-transform: uppercase;
  user-select: none;
}
.mt-logo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.mt-wrap[data-kind="insight"] .mt-logo { color: var(--mt-muted); font-size: 14px; }

.mt-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 2px 0;
}
.mt-headline {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-weight: 600;
}
.mt-badge {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--mt-line);
  border-radius: 4px;
  color: var(--mt-muted);
  font-size: 11px;
  font-weight: 500;
  line-height: 15px;
}
.mt-headline-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mt-body {
  color: var(--mt-muted);
  font-size: 12px;
  line-height: 16px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
/* Over the composer the pill covers the last lines of the thread: one line. */
.mt-wrap[data-placement="above_composer"] .mt-body { -webkit-line-clamp: 1; }

.mt-cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  max-width: 40%;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--mt-line);
  border-radius: 7px;
  background: transparent;
  color: var(--mt-accent);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.mt-cta:hover { background: var(--mt-hover); }

.mt-controls { flex: none; display: flex; align-items: center; }
.mt-icon-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--mt-muted);
  font: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.mt-icon-btn:hover, .mt-icon-btn[aria-expanded="true"] {
  background: var(--mt-hover);
  color: var(--mt-ink);
}
.mt-wrap :focus-visible {
  outline: 2px solid var(--mt-accent);
  outline-offset: 1px;
}

/* The pause menu opens toward whichever side has room (data-menu on the
   root, measured at open time), so it is never clipped by the viewport. */
.mt-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 2;
  min-width: 200px;
  padding: 4px;
  border: 1px solid var(--mt-line);
  border-radius: 10px;
  background: var(--mt-menu-surface);
  box-shadow: var(--mt-shadow);
}
.mt-wrap[data-menu="up"] .mt-menu { top: auto; bottom: calc(100% + 4px); }
.mt-menu[hidden] { display: none; }
.mt-menu-title {
  padding: 6px 8px 4px;
  color: var(--mt-muted);
  font-size: 11px;
  line-height: 16px;
}
.mt-menu-item {
  appearance: none;
  display: block;
  width: 100%;
  min-height: 32px;
  margin: 0;
  padding: 0 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--mt-ink);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.mt-menu-item:hover { background: var(--mt-hover); }

/* View progress: a 2px bar on the bottom edge, outside the content flow. */
.mt-progress {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 0;
  height: 2px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--mt-track);
  pointer-events: none;
}
.mt-progress-fill {
  display: block;
  width: 0%;
  height: 100%;
  background: var(--mt-accent);
  transition: width .1s linear;
}

/* Editable preview (advertiser creative fields). */
.mt-wrap input {
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  outline: none;
}
.mt-wrap input:focus-visible { outline: none; box-shadow: inset 0 -1px 0 var(--mt-accent); }
.mt-wrap[data-editable] .mt-body { display: block; }
.mt-cta > input { width: auto; color: inherit; }

/* Insight variant: same shell, no CTA weight, a quiet label instead of "Ad". */
.mt-wrap[data-kind="insight"] .mt-badge { border-style: dashed; }

/* Narrow windows (phones, split screens): one row leaves the copy ~110px, so
   the headline truncates after a word. The CTA drops to its own line under the
   copy and the controls stay top-right, where the thumb expects close. */
@media (max-width: 480px) {
  .mt-wrap { flex-wrap: wrap; align-items: flex-start; row-gap: 4px; }
  .mt-logo { width: 32px; height: 32px; margin-top: 2px; }
  .mt-main { flex: 1 1 calc(100% - 122px); padding-top: 2px; }
  .mt-controls { order: 2; }
  /* Indented past the logo so the CTA lines up with the copy above it. */
  .mt-cta { order: 3; max-width: calc(100% - 50px); height: 28px; margin: 0 0 2px 42px; }
}

.mt-wrap.mt-fade { opacity: 0; pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .mt-wrap, .mt-progress-fill { transition: none; }
}
`;

/**
 * The fallback brand tile: first letter of the destination host, `www.`
 * stripped ("https://www.northwind.dev" → "N"). Never throws.
 */
export function adMonogram(targetUrl: string, fallback = "A"): string {
  try {
    const host = new URL(targetUrl).hostname.replace(/^www\./i, "");
    const letter = host.match(/[a-z0-9]/i)?.[0];
    return letter ? letter.toUpperCase() : fallback;
  } catch {
    return fallback;
  }
}

/** Only an inline raster data URL may become an <img src> inside the pill. */
export function isSafeLogoSrc(value: unknown): value is string {
  return typeof value === "string" && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

/** Badge text. Sentence case; every ad is labelled (invariant 13). */
export const AD_BADGE_LABEL = "Ad";
export const INSIGHT_BADGE_LABEL = "Tip";
/** An advertiser-written insight is still paid placement, so it says so. */
export const SPONSORED_INSIGHT_BADGE_LABEL = "Sponsored";
export const INSIGHT_CLOSE_LABEL = "Close tip";
/** Close is always free to use, and always unpaid. Say so where it is clicked. */
export const AD_CLOSE_LABEL = "Close ad — no payout for this view";
export const AD_PAUSE_LABEL = "Pause ads";

/** Sentinel minute values shared by the widget menu and the popup. */
export const PAUSE_MINUTES_UNTIL_RESTART = -2;
export const PAUSE_MINUTES_INDEFINITE = -1;

/** The one pause list: the in-page ⏸ menu, the popup and the web preview. */
export const PAUSE_OPTIONS: ReadonlyArray<{ minutes: number; label: string }> = [
  { minutes: 5, label: "For 5 minutes" },
  { minutes: 10, label: "For 10 minutes" },
  { minutes: 15, label: "For 15 minutes" },
  { minutes: 60, label: "For 1 hour" },
  { minutes: PAUSE_MINUTES_UNTIL_RESTART, label: "Until the browser restarts" },
  { minutes: PAUSE_MINUTES_INDEFINITE, label: "Until I turn it back on" },
];

export const DISPLAY_MODE_COPY: Record<DisplayMode, { label: string; description: string }> = {
  persist_until_5s: {
    label: "Until the ad finishes",
    description:
      "Stays for the ad's full time, even after the answer starts. Paid when it completes.",
  },
  wait_time_only: {
    label: "Only while thinking",
    description:
      "Closes the moment the answer starts, unless your pointer is on it. Paid only if it was on screen for its full time.",
  },
};

export type ContentMode = "ads" | "insights";

export const CONTENT_MODE_COPY: Record<ContentMode, { label: string; description: string }> = {
  ads: {
    label: "Ads and insights",
    description: "Earn from short sponsored messages. A tip shows when no ad is available.",
  },
  insights: {
    label: "Insights only",
    description: "Short tips while you wait. No ads, so nothing is earned.",
  },
};

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  openai: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  grok: "Grok",
};
