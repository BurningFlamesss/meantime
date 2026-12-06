import type { PrefetchedAd } from "@meantime/shared";
import { HOVER_HOLD_MAX_MS, requiredViewSec } from "@meantime/shared";
import { AD_BADGE_LABEL, AD_CLOSE_LABEL, AD_PAUSE_LABEL, PAUSE_OPTIONS } from "@meantime/shared/pill";
import type { MountTarget } from "./adapters/base";
import { ViewportTimer } from "./viewport-timer";
import { HoverTracker } from "./hover-tracker";
import {
  PILL_SHADOW_CSS,
  applyPillHostStyles,
  chooseMenuDirection,
  createLogoTile,
  insertHost,
  isHostInPlace,
  removePillHost,
  resolveMountTarget,
} from "./pill-host";

export interface WidgetCallbacks {
  onDismiss: (reason: "dismissed" | "snoozed" | "stream_started", snoozeMinutes?: number) => void;
  onEarned: () => void;
  onClickCta: () => void;
}

export class AdWidget {
  readonly host: HTMLDivElement;
  private readonly shadow: ShadowRoot;
  private readonly wrap: HTMLDivElement;
  private readonly menu: HTMLDivElement;
  readonly timer: ViewportTimer;
  readonly hover: HoverTracker;
  readonly requiredDurationMs: number;
  private hovering = false;
  private unhoverTimer: number | null = null;
  private holdCapTimer: number | null = null;
  private holdCallback: (() => void) | null = null;
  private disposed = false;

  constructor(
    readonly ad: PrefetchedAd,
    private readonly callbacks: WidgetCallbacks,
    initialTheme: "light" | "dark" = "dark",
  ) {
    this.requiredDurationMs = requiredViewSec(ad.durationSec) * 1_000;
    this.host = document.createElement("div");
    this.host.dataset.meantime = "ad";
    this.shadow = this.host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = PILL_SHADOW_CSS;

    this.wrap = document.createElement("div");
    this.wrap.className = "mt-wrap";
    this.wrap.setAttribute("role", "complementary");
    this.wrap.setAttribute("aria-label", "Sponsored message");
    this.setTheme(initialTheme);

    // 1. Brand tile, then headline + body
    const logo = createLogoTile(ad.logoDataUrl, ad.targetUrl);
    const main = document.createElement("div");
    main.className = "mt-main";
    const headline = document.createElement("p");
    headline.className = "mt-headline";
    const badge = document.createElement("span");
    badge.className = "mt-badge";
    badge.textContent = AD_BADGE_LABEL;
    badge.setAttribute("aria-hidden", "true");
    const headlineText = document.createElement("span");
    headlineText.className = "mt-headline-text";
    headlineText.textContent = ad.headline;
    headline.append(badge, headlineText);
    const body = document.createElement("p");
    body.className = "mt-body";
    body.textContent = ad.bodyText;
    main.append(headline, body);

    // 2. Call-to-action button
    const cta = document.createElement("a");
    cta.className = "mt-cta";
    cta.textContent = ad.ctaText;
    // Defense in depth for URL protocols
    try {
      const url = new URL(ad.targetUrl);
      if (url.protocol === "http:" || url.protocol === "https:") cta.href = url.toString();
    } catch {
      // Leave the anchor without an href.
    }
    cta.target = "_blank";
    cta.rel = "noopener noreferrer sponsored";
    cta.addEventListener("click", () => this.callbacks.onClickCta());

    // 3. Necessary interaction controls (Pause + Dismiss)
    const controls = document.createElement("div");
    controls.className = "mt-controls";

    const snoozeBtn = document.createElement("button");
    snoozeBtn.type = "button"; // never submit the host site's composer form
    snoozeBtn.className = "mt-icon-btn";
    snoozeBtn.title = AD_PAUSE_LABEL;
    snoozeBtn.setAttribute("aria-label", AD_PAUSE_LABEL);
    snoozeBtn.setAttribute("aria-haspopup", "menu");
    snoozeBtn.setAttribute("aria-expanded", "false");
    snoozeBtn.textContent = "⏸";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "mt-icon-btn";
    // Closing is always allowed and never paid; the label says so.
    closeBtn.title = AD_CLOSE_LABEL;
    closeBtn.setAttribute("aria-label", AD_CLOSE_LABEL);
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => {
      this.cancelHoverHold();
      this.callbacks.onDismiss("dismissed");
      this.destroy(false);
    });

    this.menu = document.createElement("div");
    this.menu.className = "mt-menu";
    this.menu.hidden = true;
    this.menu.setAttribute("role", "menu");
    this.menu.setAttribute("aria-label", AD_PAUSE_LABEL);
    const menuTitle = document.createElement("div");
    menuTitle.className = "mt-menu-title";
    menuTitle.setAttribute("aria-hidden", "true");
    menuTitle.textContent = AD_PAUSE_LABEL;
    this.menu.append(menuTitle);
    for (const { label, minutes } of PAUSE_OPTIONS) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "mt-menu-item";
      item.setAttribute("role", "menuitem");
      item.textContent = label;
      item.addEventListener("click", () => {
        this.cancelHoverHold();
        this.callbacks.onDismiss("snoozed", minutes);
        this.destroy(false);
      });
      this.menu.append(item);
    }

    const menuItems = (): HTMLButtonElement[] =>
      Array.from(this.menu.querySelectorAll<HTMLButtonElement>(".mt-menu-item"));
    const setMenuOpen = (open: boolean, restoreFocus = false) => {
      this.menu.hidden = !open;
      if (open) this.wrap.dataset.menu = chooseMenuDirection(this.wrap, this.menu);
      snoozeBtn.setAttribute("aria-expanded", String(open));
      // Menu-button pattern: focus moves into the menu on open and back to
      // the button when the menu is dismissed with the keyboard.
      if (open) menuItems()[0]?.focus({ preventScroll: true });
      else if (restoreFocus) snoozeBtn.focus({ preventScroll: true });
    };
    snoozeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setMenuOpen(this.menu.hidden);
    });
    // Close the menu on outside interaction / Escape without closing the ad.
    this.shadow.addEventListener(
      "pointerdown",
      (e) => {
        if (this.menu.hidden) return;
        const target = e.target as Node | null;
        if (target && !this.menu.contains(target) && target !== snoozeBtn) setMenuOpen(false);
      },
      { capture: true },
    );
    // Keys are handled only while the menu is open and focus is inside it,
    // so the host page's own shortcuts are never swallowed.
    this.host.addEventListener("keydown", (e) => {
      if (this.menu.hidden) return;
      const key = (e as KeyboardEvent).key;
      if (key === "Escape") {
        setMenuOpen(false, true);
        return;
      }
      const items = menuItems();
      const current = items.findIndex((item) => item === this.shadow.activeElement);
      if (current === -1) return;
      if (key === "Tab") {
        setMenuOpen(false);
        return;
      }
      const last = items.length - 1;
      const next =
        key === "ArrowDown" ? (current + 1) % items.length
        : key === "ArrowUp" ? (current - 1 + items.length) % items.length
        : key === "Home" ? 0
        : key === "End" ? last
        : -1;
      if (next === -1) return;
      e.preventDefault();
      items[next]?.focus({ preventScroll: true });
    });

    controls.append(snoozeBtn, closeBtn, this.menu);

    // Bottom-border progress: the only non-content chrome, and it overlays
    // the card edge instead of consuming a content row.
    const progress = document.createElement("div");
    progress.className = "mt-progress";
    progress.setAttribute("role", "progressbar");
    progress.setAttribute("aria-label", "Ad view progress");
    progress.setAttribute("aria-valuemin", "0");
    progress.setAttribute("aria-valuemax", "100");
    progress.setAttribute("aria-valuenow", "0");
    const progressFill = document.createElement("span");
    progressFill.className = "mt-progress-fill";
    progress.append(progressFill);

    this.wrap.append(logo, main, cta, controls, progress);
    this.shadow.append(style, this.wrap);

    this.timer = new ViewportTimer(this.host, this.requiredDurationMs);
    this.timer.onProgress = (ratio) => {
      const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
      progressFill.style.width = `${percent}%`;
      progress.setAttribute("aria-valuenow", String(percent));
    };
    this.hover = new HoverTracker(this.host);

    // A hover keeps the ad on screen (and keeps the viewport clock running),
    // so a reader is never yanked away mid-sentence. Transitions between the
    // widget's own children arrive as leave/enter pairs; the 250 ms grace
    // means moving from the headline to the CTA is still one hover.
    const onEnter = () => {
      if (this.unhoverTimer !== null) {
        clearTimeout(this.unhoverTimer);
        this.unhoverTimer = null;
      }
      this.hovering = true;
    };

    const onLeave = () => {
      if (this.unhoverTimer !== null) clearTimeout(this.unhoverTimer);
      this.unhoverTimer = window.setTimeout(() => {
        this.unhoverTimer = null;
        if (this.pointerStillOver()) return; // pointer came back / never truly left
        this.hovering = false;
        this.releaseHold();
      }, 250);
    };

    this.host.addEventListener("pointerenter", onEnter, { passive: true });
    this.host.addEventListener("mouseenter", onEnter, { passive: true });
    this.host.addEventListener("pointerleave", onLeave, { passive: true });
    this.host.addEventListener("mouseleave", onLeave, { passive: true });

    this.wrap.addEventListener("pointerenter", onEnter, { passive: true });
    this.wrap.addEventListener("mouseenter", onEnter, { passive: true });
    this.wrap.addEventListener("pointerleave", onLeave, { passive: true });
    this.wrap.addEventListener("mouseleave", onLeave, { passive: true });

    // The timer only reports that the required view was earned. The controller
    // decides whether to close now or hold the ad for an active hover.
    this.timer.onEarned = () => {
      this.callbacks.onEarned();
    };
  }

  get isUserHovering(): boolean {
    if (this.disposed) return false;
    if (this.pointerStillOver()) return true;
    return this.hovering;
  }

  private pointerStillOver(): boolean {
    if (!this.host.isConnected) return false;
    try {
      return this.host.matches(":hover") || this.wrap.matches(":hover");
    } catch {
      return false;
    }
  }

  /**
   * Hold an already-finished ad open for as long as the pointer rests on it,
   * then run `close`. Returns false when the widget is not hovered and the
   * caller should close immediately. The hold is capped by HOVER_HOLD_MAX_MS.
   */
  holdUntilPointerLeave(close: () => void): boolean {
    // Use the live pointer state, not the 250 ms leave-grace flag: a close that
    // arrives just as the pointer leaves must not wait for a leave event that
    // already happened.
    if (this.disposed || !this.pointerStillOver()) return false;
    this.holdCallback = close;
    if (this.holdCapTimer !== null) clearTimeout(this.holdCapTimer);
    this.holdCapTimer = window.setTimeout(() => {
      this.holdCapTimer = null;
      this.hovering = false;
      this.releaseHold();
    }, HOVER_HOLD_MAX_MS);
    return true;
  }

  private releaseHold(): void {
    if (this.holdCapTimer !== null) {
      clearTimeout(this.holdCapTimer);
      this.holdCapTimer = null;
    }
    const close = this.holdCallback;
    this.holdCallback = null;
    if (close) close();
  }

  private cancelHoverHold(): void {
    if (this.unhoverTimer !== null) {
      clearTimeout(this.unhoverTimer);
      this.unhoverTimer = null;
    }
    if (this.holdCapTimer !== null) {
      clearTimeout(this.holdCapTimer);
      this.holdCapTimer = null;
    }
    this.holdCallback = null;
    this.hovering = false;
  }

  /** All visual state lives on the wrap; the host keeps a copy for debugging. */
  setTheme(theme: "light" | "dark"): void {
    this.wrap.dataset.theme = theme;
    this.host.dataset.theme = theme;
  }

  mount(target: HTMLElement | MountTarget, placement?: string, theme?: "light" | "dark", platform?: string): void {
    if (placement) {
      this.host.dataset.placement = placement;
      this.wrap.dataset.placement = placement;
    }
    if (platform) this.host.dataset.platform = platform;
    if (theme) this.setTheme(theme);
    const { el, pos } = resolveMountTarget(target);
    insertHost(this.host, el, pos);
    // Styled after insertion so the column measurement sees the live layout.
    this.applyHostStyles(pos === "append" ? null : el);
    this.timer.start();
    this.hover.start();
  }

  private applyHostStyles(anchor: HTMLElement | null): void {
    applyPillHostStyles(this.host, this.host.dataset.placement ?? "thinking_indicator", anchor);
  }

  reanchor(target: HTMLElement | MountTarget): void {
    if (this.disposed) return;
    const { el, pos } = resolveMountTarget(target);
    if (isHostInPlace(this.host, el, pos)) return;
    insertHost(this.host, el, pos);
    this.applyHostStyles(pos === "append" ? null : el);
  }

  /** Fade out and remove. Hover holds are handled by the controller before this. */
  destroy(earnedFade: boolean): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelHoverHold();
    this.timer.destroy();
    this.hover.destroy();
    if (earnedFade) {
      this.wrap.classList.add("mt-fade");
      setTimeout(() => removePillHost(this.host), 700);
    } else {
      removePillHost(this.host);
    }
  }
}
