import { PILL_CSS, adMonogram, isSafeLogoSrc } from "@meantime/shared/pill";
import type { MountPosition, MountTarget } from "./adapters/base";

/** Shadow-root stylesheet for both pills: host reset + the shared pill rules. */
export const PILL_SHADOW_CSS = `:host{all:initial;display:block;font-family:inherit}\n${PILL_CSS}`;

/**
 * The brand tile at the start of the pill. Only a validated raster data URL
 * becomes an <img>; anything else, or an image that fails to decode, falls
 * back to a text monogram so the pill never shows a broken image.
 */
export function createLogoTile(logo: string | null | undefined, monogramSource: string): HTMLSpanElement {
  const tile = document.createElement("span");
  tile.className = "mt-logo";
  tile.setAttribute("aria-hidden", "true");
  const monogram = () => {
    tile.replaceChildren();
    tile.textContent = adMonogram(monogramSource);
  };
  if (!isSafeLogoSrc(logo)) {
    monogram();
    return tile;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.decoding = "async";
  img.draggable = false;
  img.addEventListener("error", monogram, { once: true });
  img.src = logo;
  tile.append(img);
  return tile;
}

/** Bounds on the column search, so a mount never walks a whole thread. */
const COLUMN_SEARCH_MAX_NODES = 150;
const COLUMN_SEARCH_MAX_DEPTH = 6;

function pxValue(value: string): number | null {
  if (!value.endsWith("px")) return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Find the conversation column inside a turn: the widest element with a
 * fixed (px) max-width that is actually narrower than the space the host
 * will get. The user's own bubble is also constrained, but always narrower
 * than the column, so "widest" picks the column. Percent max-widths (the
 * right-aligned user bubble on ChatGPT) are skipped.
 */
function findColumn(turn: HTMLElement, availableWidth: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestWidth = 0;
  let visited = 0;
  const queue: Array<{ el: HTMLElement; depth: number }> = [{ el: turn, depth: 0 }];
  while (queue.length > 0 && visited < COLUMN_SEARCH_MAX_NODES) {
    const next = queue.shift();
    if (!next) break;
    visited += 1;
    const { el, depth } = next;
    const maxWidth = pxValue(getComputedStyle(el).maxWidth);
    if (maxWidth !== null) {
      const width = el.getBoundingClientRect().width;
      if (width > bestWidth && width < availableWidth - 1) {
        best = el;
        bestWidth = width;
      }
    }
    if (depth < COLUMN_SEARCH_MAX_DEPTH) {
      for (const child of Array.from(el.children)) {
        if (child instanceof HTMLElement) queue.push({ el: child, depth: depth + 1 });
      }
    }
  }
  return best;
}

/**
 * Inline styles for the host element only. The host page is never restyled:
 * in the thinking slot the host is a block sibling after the user turn and
 * copies the column's max-width and side padding, so the pill starts on the
 * same left edge as the answer that is about to appear.
 */
export function applyPillHostStyles(host: HTMLElement, placement: string, anchor: HTMLElement | null): void {
  host.style.cssText = "";
  if (placement === "above_composer") {
    // Zero-height overlay on the composer: nothing on the page moves.
    host.style.cssText =
      "position:absolute;bottom:100%;left:0;right:0;height:0;overflow:visible;pointer-events:none;z-index:40";
    return;
  }
  host.style.position = "relative";
  host.style.display = "block";
  host.style.margin = "6px auto";
  const container = anchor?.parentElement;
  if (!anchor || !container) return;
  const column = findColumn(anchor, container.getBoundingClientRect().width);
  if (!column) return;
  const cs = getComputedStyle(column);
  host.style.maxWidth = cs.maxWidth;
  host.style.paddingLeft = cs.paddingLeft;
  host.style.paddingRight = cs.paddingRight;
  // A column that is not centred in the container (sidebar-offset layouts)
  // keeps its offset instead of the auto margins.
  const colRect = column.getBoundingClientRect();
  const boxRect = container.getBoundingClientRect();
  const centred = Math.abs(colRect.left - boxRect.left - (boxRect.right - colRect.right)) <= 2;
  if (!centred) {
    host.style.marginLeft = `${Math.max(0, Math.round(colRect.left - boxRect.left))}px`;
    host.style.marginRight = "0";
  }
}

export function resolveMountTarget(target: HTMLElement | MountTarget): { el: HTMLElement; pos: MountPosition } {
  if ("element" in target) return { el: target.element, pos: target.position };
  return { el: target, pos: "after" };
}

export function insertHost(host: HTMLElement, el: HTMLElement, pos: MountPosition): void {
  if (pos === "before") el.before(host);
  else if (pos === "append") el.append(host);
  else el.after(host);
}

export function isHostInPlace(host: HTMLElement, el: HTMLElement, pos: MountPosition): boolean {
  if (pos === "after") return el.nextElementSibling === host;
  if (pos === "before") return el.previousElementSibling === host;
  return el.lastElementChild === host;
}

/**
 * Remove the host. The parent goes too only when it is our own
 * above-composer portal and now empty; host-site elements are never removed.
 */
export function removePillHost(host: HTMLElement): void {
  const parent = host.parentElement;
  host.remove();
  if (parent && parent.dataset.aboveComposerPortal === "true" && parent.childElementCount === 0) {
    parent.remove();
  }
}

/**
 * Open a pill's menu toward the side with room. Measured at open time
 * because the pill may sit near the top of the thread or over the composer.
 */
export function chooseMenuDirection(wrap: HTMLElement, menu: HTMLElement): "up" | "down" {
  const wrapRect = wrap.getBoundingClientRect();
  const menuHeight = menu.getBoundingClientRect().height || 240;
  const below = window.innerHeight - wrapRect.bottom;
  const above = wrapRect.top;
  return below >= menuHeight + 8 || below >= above ? "down" : "up";
}
