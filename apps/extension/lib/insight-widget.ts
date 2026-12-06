import type { Insight } from "@meantime/shared";
import {
  INSIGHT_BADGE_LABEL,
  INSIGHT_CLOSE_LABEL,
  SPONSORED_INSIGHT_BADGE_LABEL,
} from "@meantime/shared/pill";
import type { MountTarget } from "./adapters/base";
import {
  PILL_SHADOW_CSS,
  applyPillHostStyles,
  insertHost,
  isHostInPlace,
  removePillHost,
  resolveMountTarget,
} from "./pill-host";

/**
 * The insight pill: the same shell as the ad pill, with a "Tip" badge and no
 * timer, because nothing is earned. It is what a new install, or a region
 * with no campaigns yet, sees in the wait.
 */
export class InsightWidget {
  readonly host: HTMLElement;
  private readonly shadow: ShadowRoot;
  private readonly wrap: HTMLElement;
  private disposed = false;

  constructor(
    readonly insight: Insight,
    private readonly callbacks: { onDismiss: () => void; onClickCta: () => void },
    theme: "light" | "dark",
  ) {
    this.host = document.createElement("div");
    this.host.dataset.meantime = "insight";
    this.shadow = this.host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = PILL_SHADOW_CSS;

    this.wrap = document.createElement("div");
    this.wrap.className = "mt-wrap";
    this.wrap.dataset.kind = "insight";
    this.wrap.setAttribute("role", "complementary");
    const sponsored = insight.sourceType === "advertiser";
    this.wrap.setAttribute("aria-label", sponsored ? "Sponsored tip" : "Tip");
    this.setTheme(theme);

    const main = document.createElement("div");
    main.className = "mt-main";
    const headline = document.createElement("p");
    headline.className = "mt-headline";
    const badge = document.createElement("span");
    badge.className = "mt-badge";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = sponsored ? SPONSORED_INSIGHT_BADGE_LABEL : INSIGHT_BADGE_LABEL;
    const title = document.createElement("span");
    title.className = "mt-headline-text";
    title.textContent = insight.title;
    headline.append(badge, title);
    const body = document.createElement("p");
    body.className = "mt-body";
    body.textContent = insight.introduction;
    main.append(headline, body);
    // Same tile slot as the ad pill so both pills share one silhouette.
    const tile = document.createElement("span");
    tile.className = "mt-logo";
    tile.setAttribute("aria-hidden", "true");
    tile.textContent = "✦";
    this.wrap.append(tile, main);

    if (insight.destinationUrl) {
      const cta = document.createElement("a");
      cta.className = "mt-cta";
      try {
        const url = new URL(insight.destinationUrl.trim());
        if (url.protocol === "http:" || url.protocol === "https:") cta.href = url.toString();
      } catch {
        // Leave the anchor without an href.
      }
      cta.target = "_blank";
      cta.rel = sponsored ? "noopener noreferrer sponsored" : "noopener noreferrer";
      cta.textContent = insight.ctaLabel ?? "Read more";
      cta.addEventListener("click", () => this.callbacks.onClickCta());
      this.wrap.append(cta);
    }

    const controls = document.createElement("div");
    controls.className = "mt-controls";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "mt-icon-btn";
    close.title = INSIGHT_CLOSE_LABEL;
    close.setAttribute("aria-label", INSIGHT_CLOSE_LABEL);
    close.textContent = "×";
    close.addEventListener("click", () => {
      this.callbacks.onDismiss();
      this.destroy();
    });
    controls.append(close);
    this.wrap.append(controls);

    this.shadow.append(style, this.wrap);
  }

  setTheme(theme: "light" | "dark"): void {
    this.wrap.dataset.theme = theme;
    this.host.dataset.theme = theme;
  }

  mount(target: HTMLElement | MountTarget, placement: string, platform: string): void {
    this.host.dataset.placement = placement;
    this.wrap.dataset.placement = placement;
    this.host.dataset.platform = platform;
    const { el, pos } = resolveMountTarget(target);
    insertHost(this.host, el, pos);
    applyPillHostStyles(this.host, placement, pos === "append" ? null : el);
  }

  reanchor(target: HTMLElement | MountTarget): void {
    if (this.disposed) return;
    const { el, pos } = resolveMountTarget(target);
    if (isHostInPlace(this.host, el, pos)) return;
    insertHost(this.host, el, pos);
    applyPillHostStyles(this.host, this.host.dataset.placement ?? "thinking_indicator", pos === "append" ? null : el);
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    removePillHost(this.host);
  }
}
