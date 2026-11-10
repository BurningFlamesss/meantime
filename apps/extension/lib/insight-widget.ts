import type { Insight } from "@meantime/shared";
import type { MountPosition, MountTarget } from "./adapters/base";

const CSS = `
:host { all: initial; display: block; box-sizing: border-box; }
* { box-sizing: border-box; }
/*
 * Reference design: cyan insight card (#142124 / #22d3ee border) with a
 * BookOpen-ish glyph, kicker + title + one-line intro. Light theme keeps the
 * same hues at near-white luminance.
 */
:host([data-placement="above_composer"]) .mt-wrap {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  margin: 0 auto 8px auto;
  max-width: 768px;
  width: calc(100% - 24px);
  pointer-events: auto;
  height: 44px;
  min-height: 44px;
  padding: 6px 13px;
  gap: 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
}

.mt-wrap {
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 14px;
  border-radius: 7px;
  font-size: 12px;
  line-height: 1.4;
  border: 1px solid #22d3ee3a;
  background: #142124;
  color: #6bcad6;
}
.mt-glyph { flex: none; color: #22d3ee; }
.mt-main { flex: 1 1 auto; min-width: 0; }
.mt-kicker { margin: 0; font-family: ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace; font-size: 8px; letter-spacing: .08em; text-transform: uppercase; color: #529aad; }
.mt-title { margin: 4px 0 0; font-size: 12px; font-weight: 550; color: #d3ecf1; }
.mt-intro { margin: 5px 0 0; font-size: 11px; color: #708f96; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.mt-cta { flex: none; align-self: center; font-size: 11px; font-weight: 600; color: #80c9d0; text-decoration: none; display: inline-flex; align-items: center; gap: 5px; padding: 5px 8px; border-radius: 5px; }
.mt-cta:hover { background: #22d3ee14; }
.mt-close { flex: none; appearance: none; background: none; border: none; cursor: pointer; font-size: 12px; line-height: 1; color: #4e7f8c; opacity: .7; padding: 4px; align-self: flex-start; }
.mt-close:hover { opacity: 1; }
:host([data-theme="light"]) .mt-wrap { border-color: #0e74903a; background: #eefcfd; color: #0e7490; }
:host([data-theme="light"]) .mt-kicker { color: #0e7490; }
:host([data-theme="light"]) .mt-title { color: #164e63; }
:host([data-theme="light"]) .mt-intro { color: #476a76; }
:host([data-theme="light"]) .mt-glyph { color: #0891b2; }
:host([data-theme="light"]) .mt-cta { color: #0e7490; }
:host([data-theme="light"]) .mt-close { color: #0e7490; }
`;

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
    this.host.setAttribute("data-meantime", "insight");
    this.host.dataset.theme = theme;
    this.shadow = this.host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = CSS;

    this.wrap = document.createElement("div");
    this.wrap.className = "mt-wrap";

    const main = document.createElement("div");
    main.className = "mt-main";
    // Open-book glyph drawn inline: keeps the closed Shadow DOM free of
    // external assets while matching the reference insight card.
    const glyph = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    glyph.setAttribute("viewBox", "0 0 24 24");
    glyph.setAttribute("width", "16");
    glyph.setAttribute("height", "16");
    glyph.setAttribute("fill", "none");
    glyph.setAttribute("stroke", "currentColor");
    glyph.setAttribute("stroke-width", "2");
    glyph.setAttribute("stroke-linecap", "round");
    glyph.setAttribute("stroke-linejoin", "round");
    glyph.setAttribute("aria-hidden", "true");
    glyph.classList.add("mt-glyph");
    const spine = document.createElementNS("http://www.w3.org/2000/svg", "path");
    spine.setAttribute("d", "M12 7v14");
    const leaves = document.createElementNS("http://www.w3.org/2000/svg", "path");
    leaves.setAttribute("d", "M2 6h4v14H2zM20 6h-2v14h2z");
    glyph.append(spine, leaves);

    const kicker = document.createElement("p");
    kicker.className = "mt-kicker";
    kicker.textContent = this.insight.sourceType === "advertiser" ? "Sponsored educational" : "Daily insight";
    const title = document.createElement("p");
    title.className = "mt-title";
    title.textContent = this.insight.title;
    const intro = document.createElement("p");
    intro.className = "mt-intro";
    intro.textContent = this.insight.introduction;
    main.append(kicker, title, intro);

    let cta: HTMLAnchorElement | null = null;
    if (this.insight.destinationUrl) {
      cta = document.createElement("a");
      cta.className = "mt-cta";
      // Defense in depth: only set href if protocol is http or https
      const url = this.insight.destinationUrl.trim();
      if (url.startsWith("http://") || url.startsWith("https://")) {
        cta.href = url;
      }
      cta.target = "_blank";
      cta.rel = "noopener noreferrer";
      cta.textContent = this.insight.ctaLabel ?? "Read more";
      cta.addEventListener("click", () => this.callbacks.onClickCta());
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "mt-close";
    close.setAttribute("aria-label", "Dismiss insight");
    close.textContent = "✕";
    close.addEventListener("click", () => {
      this.callbacks.onDismiss();
      this.destroy();
    });

    this.wrap.append(glyph, main);
    if (cta) this.wrap.append(cta);
    this.wrap.append(close);
    this.shadow.append(style, this.wrap);
  }

  mount(target: HTMLElement | MountTarget, placement: string, platform: string): void {
    this.host.dataset.placement = placement;
    this.host.dataset.platform = platform;
    if (placement === "above_composer") {
      this.host.style.cssText =
        "position:absolute;bottom:100%;left:0;right:0;height:0;overflow:visible;pointer-events:none;z-index:40";
      this.wrap.style.pointerEvents = "auto";
    } else {
      this.host.style.cssText = "position:relative;display:block;width:100%;max-width:100%;margin:6px 0;z-index:10";
    }
    const el = "element" in target ? target.element : target;
    const pos: MountPosition = "position" in target ? target.position : "after";
    if (pos === "before") el.before(this.host);
    else if (pos === "append") el.append(this.host);
    else el.after(this.host);
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.host.remove();
  }
}
