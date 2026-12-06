#!/usr/bin/env node
/**
 * Browser test for the extension's ad pill (apps/extension/lib/ad-widget.ts).
 *
 * Bundles the real AdWidget with esbuild, mounts it in headless Chromium and
 * drives it with the keyboard and mouse:
 * - the pause menu: opening with Enter, focus on the first item, ArrowUp /
 *   ArrowDown wrapping, Home / End, Escape (closes and refocuses the button),
 *   Tab (closes), aria-expanded, and an item choosing `snoozed` with its
 *   minutes;
 * - the close button reporting `dismissed` and removing the host;
 * - the accessibility tree a screen reader gets: the labelled region, named
 *   buttons, aria-expanded, the menu and its focused item;
 * - the viewport timer earning a 2-second view, and not earning it while the
 *   pill is scrolled out of view.
 *
 * The widget lives in a closed shadow root, so the page wraps attachShadow to
 * keep a handle for the test; the widget code itself is unchanged.
 *
 * Prerequisites: `pnpm build` (the bundle imports @meantime/shared from
 * dist) and a Playwright Chromium (`pnpm exec playwright install chromium`).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const extensionDir = fileURLToPath(new URL("apps/extension/", root));
if (!existsSync(fileURLToPath(new URL("packages/shared/dist/index.js", root)))) {
  console.error("Build @meantime/shared first: pnpm build");
  process.exit(1);
}

// esbuild ships with tsx (a dev dependency of the API); borrow it rather than
// add a root dependency, as scripts/test-extension.mjs does with tsx.
const requireFromApi = createRequire(new URL("apps/api/package.json", root));
const requireFromTsx = createRequire(requireFromApi.resolve("tsx"));
const esbuild = requireFromTsx("esbuild");
const { chromium } = await import("playwright");

const bundle = await esbuild.build({
  stdin: {
    contents: `export { AdWidget } from "./lib/ad-widget.ts";`,
    resolveDir: extensionDir,
    loader: "ts",
  },
  bundle: true,
  format: "iife",
  globalName: "MT",
  target: "chrome120",
  write: false,
  logLevel: "silent",
});
const widgetJs = bundle.outputFiles[0]?.text;
assert.ok(widgetJs, "esbuild produced no output");

// Made-up copy; no real brand.
const SAMPLE_AD = {
  adId: "ad-test",
  campaignId: "cmp-test",
  leaseId: "lease-test",
  leaseToken: "payload.signature",
  issuedAt: 0,
  expiresAt: 4_102_444_800,
  cpiMicro: "20000",
  durationSec: 2,
  headline: "Plan your week in ten minutes",
  bodyText: "A calm planner for people who juggle too much.",
  ctaText: "Try it",
  targetUrl: "https://example.test/planner",
  logoDataUrl: null,
  targetPlatforms: [],
  frequencyCap: { maxPerDay: 3, cooldownSec: 60 },
};

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>widget test</title></head>
<body style="margin:0;font-family:sans-serif">
  <button id="before">before</button>
  <main id="slot" style="padding:24px"></main>
  <div id="spacer" style="height:3000px"></div>
  <button id="after">after</button>
</body></html>`;

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`not ok - ${name}`);
    console.error(err instanceof Error ? err.stack ?? err.message : err);
  }
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });

  /** Fresh page with one mounted widget and a record of its callbacks. */
  async function mountWidget() {
    const page = await context.newPage();
    await page.setContent(PAGE);
    await page.evaluate(() => {
      const original = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (init) {
        const shadowRoot = original.call(this, init);
        if (this instanceof HTMLElement && this.dataset.meantime === "ad") window.__mtShadow = shadowRoot;
        return shadowRoot;
      };
    });
    await page.addScriptTag({ content: widgetJs });
    await page.evaluate((ad) => {
      window.__mtEvents = [];
      const widget = new window.MT.AdWidget(ad, {
        onDismiss: (reason, minutes) => window.__mtEvents.push({ kind: "dismiss", reason, minutes }),
        onEarned: () => window.__mtEvents.push({ kind: "earned", at: performance.now() }),
        onClickCta: () => window.__mtEvents.push({ kind: "cta" }),
      });
      window.__mtWidget = widget;
      widget.mount(document.getElementById("slot"), undefined, "dark");
    }, SAMPLE_AD);
    await page.bringToFront();
    return page;
  }

  /** What the closed shadow root shows: menu state, focus and the aria flag. */
  const state = (page) =>
    page.evaluate(() => {
      const shadowRoot = window.__mtShadow;
      const menu = shadowRoot?.querySelector(".mt-menu");
      const button = shadowRoot?.querySelector(".mt-icon-btn[aria-haspopup='menu']");
      const items = Array.from(shadowRoot?.querySelectorAll(".mt-menu-item") ?? []);
      const active = shadowRoot?.activeElement ?? null;
      return {
        mounted: !!document.querySelector("[data-meantime='ad']"),
        menuOpen: menu ? !menu.hidden : false,
        expanded: button?.getAttribute("aria-expanded") ?? null,
        focusIndex: items.indexOf(active),
        buttonFocused: active === button,
        itemCount: items.length,
        itemRoles: items.map((item) => item.getAttribute("role")),
        events: window.__mtEvents,
      };
    });

  const focusPauseButton = (page) =>
    page.evaluate(() => window.__mtShadow?.querySelector(".mt-icon-btn[aria-haspopup='menu']")?.focus());

  await test("the pill mounts in a closed shadow root with labelled controls", async () => {
    const page = await mountWidget();
    const info = await page.evaluate(() => {
      const host = document.querySelector("[data-meantime='ad']");
      const shadowRoot = window.__mtShadow;
      return {
        hostShadowRoot: host?.shadowRoot ?? null,
        headline: shadowRoot?.querySelector(".mt-headline-text")?.textContent,
        badge: shadowRoot?.querySelector(".mt-badge")?.textContent,
        labels: Array.from(shadowRoot?.querySelectorAll(".mt-icon-btn") ?? []).map((b) => b.getAttribute("aria-label")),
        ctaRel: shadowRoot?.querySelector(".mt-cta")?.getAttribute("rel"),
      };
    });
    assert.equal(info.hostShadowRoot, null, "the shadow root must be closed");
    assert.equal(info.headline, SAMPLE_AD.headline);
    assert.ok(info.badge && info.badge.length > 0, "the ad is labelled");
    assert.equal(info.labels.length, 2);
    assert.ok(info.labels.every((label) => typeof label === "string" && label.length > 0));
    assert.match(info.ctaRel ?? "", /sponsored/);
    const s = await state(page);
    assert.equal(s.menuOpen, false);
    assert.equal(s.expanded, "false");
    assert.ok(s.itemRoles.every((role) => role === "menuitem"));
    await page.close();
  });

  await test("Enter opens the pause menu and focuses the first item", async () => {
    const page = await mountWidget();
    await focusPauseButton(page);
    await page.keyboard.press("Enter");
    const s = await state(page);
    assert.equal(s.menuOpen, true);
    assert.equal(s.expanded, "true");
    assert.equal(s.focusIndex, 0);
    await page.close();
  });

  await test("ArrowDown / ArrowUp move through the items and wrap", async () => {
    const page = await mountWidget();
    await focusPauseButton(page);
    await page.keyboard.press("Enter");
    const { itemCount } = await state(page);
    assert.ok(itemCount >= 3);
    await page.keyboard.press("ArrowDown");
    assert.equal((await state(page)).focusIndex, 1);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    assert.equal((await state(page)).focusIndex, itemCount - 1, "ArrowUp on the first item wraps to the last");
    await page.keyboard.press("ArrowDown");
    assert.equal((await state(page)).focusIndex, 0, "ArrowDown on the last item wraps to the first");
    await page.close();
  });

  await test("Home and End jump to the first and last items", async () => {
    const page = await mountWidget();
    await focusPauseButton(page);
    await page.keyboard.press("Enter");
    const { itemCount } = await state(page);
    await page.keyboard.press("End");
    assert.equal((await state(page)).focusIndex, itemCount - 1);
    await page.keyboard.press("Home");
    assert.equal((await state(page)).focusIndex, 0);
    await page.close();
  });

  await test("Escape closes the menu, keeps the ad and refocuses the button", async () => {
    const page = await mountWidget();
    await focusPauseButton(page);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    const s = await state(page);
    assert.equal(s.menuOpen, false);
    assert.equal(s.expanded, "false");
    assert.equal(s.buttonFocused, true);
    assert.equal(s.mounted, true);
    assert.deepEqual(s.events.filter((e) => e.kind === "dismiss"), []);
    await page.close();
  });

  await test("Tab closes the menu without dismissing the ad", async () => {
    const page = await mountWidget();
    await focusPauseButton(page);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const s = await state(page);
    assert.equal(s.menuOpen, false);
    assert.equal(s.expanded, "false");
    assert.equal(s.mounted, true);
    await page.close();
  });

  await test("keys reach the host page while the menu is closed", async () => {
    const page = await mountWidget();
    await page.evaluate(() => {
      window.__mtPageKeys = [];
      document.addEventListener("keydown", (e) => window.__mtPageKeys.push({ key: e.key, prevented: e.defaultPrevented }));
    });
    await focusPauseButton(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    const keys = await page.evaluate(() => window.__mtPageKeys);
    assert.deepEqual(keys, [
      { key: "ArrowDown", prevented: false },
      { key: "End", prevented: false },
    ]);
    assert.equal((await state(page)).menuOpen, false);
    await page.close();
  });

  // What a screen reader is given. Playwright's aria snapshot stops at a
  // closed shadow root; Chromium's own accessibility tree does not.
  await test("the accessibility tree names the region, buttons and menu", async () => {
    const page = await mountWidget();
    const cdp = await page.context().newCDPSession(page);
    const axTree = async () => {
      const { nodes } = await cdp.send("Accessibility.getFullAXTree");
      return nodes
        .filter((n) => !n.ignored)
        .map((n) => ({
          role: n.role?.value,
          name: n.name?.value ?? "",
          props: Object.fromEntries((n.properties ?? []).map((p) => [p.name, p.value.value])),
        }));
    };
    const closed = await axTree();
    assert.ok(closed.some((n) => n.role === "complementary" && n.name === "Sponsored message"));
    const pause = closed.find((n) => n.role === "button" && n.props.hasPopup === "menu");
    assert.ok(pause && pause.name.length > 0, "the pause button has a name");
    assert.equal(pause.props.expanded, false);
    assert.ok(closed.some((n) => n.role === "button" && /no payout/i.test(n.name)), "close says it is unpaid");
    assert.ok(closed.some((n) => n.role === "progressbar" && n.name.length > 0));
    assert.equal(closed.some((n) => n.role === "menuitem"), false, "a closed menu is hidden");

    // Tab order on this page: #before, the call to action, then Pause.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal((await state(page)).expanded, "false");
    assert.equal(
      await page.evaluate(() => window.__mtShadow?.activeElement?.getAttribute("aria-haspopup")),
      "menu",
      "Pause follows the call to action in the tab order",
    );
    await page.keyboard.press("Enter");
    const open = await axTree();
    assert.equal(open.find((n) => n.role === "button" && n.props.hasPopup === "menu")?.props.expanded, true);
    assert.ok(open.some((n) => n.role === "menu" && n.name.length > 0));
    const items = open.filter((n) => n.role === "menuitem");
    assert.equal(items.length, (await state(page)).itemCount);
    assert.equal(items[0]?.props.focused, true, "the first item is announced as focused");
    await page.close();
  });

  await test("a click outside the menu closes it", async () => {
    const page = await mountWidget();
    const button = await page.evaluateHandle(() => window.__mtShadow?.querySelector(".mt-icon-btn[aria-haspopup='menu']"));
    await button.asElement()?.click();
    assert.equal((await state(page)).menuOpen, true);
    await page.evaluate(() => {
      const headline = window.__mtShadow?.querySelector(".mt-headline");
      headline?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    });
    const s = await state(page);
    assert.equal(s.menuOpen, false);
    assert.equal(s.expanded, "false");
    await page.close();
  });

  await test("choosing an item reports `snoozed` with its minutes and removes the pill", async () => {
    const page = await mountWidget();
    await focusPauseButton(page);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const s = await state(page);
    assert.equal(s.mounted, false);
    assert.deepEqual(s.events.filter((e) => e.kind === "dismiss"), [{ kind: "dismiss", reason: "snoozed", minutes: 10 }]);
    await page.close();
  });

  await test("the close button reports `dismissed` and removes the pill", async () => {
    const page = await mountWidget();
    const close = await page.evaluateHandle(() => window.__mtShadow?.querySelector(".mt-icon-btn:not([aria-haspopup])"));
    await close.asElement()?.click();
    // destroy() may fade out first; wait for the host to leave the DOM.
    await page.waitForFunction(() => !document.querySelector("[data-meantime='ad']"), null, { timeout: 2_000 });
    const s = await state(page);
    assert.deepEqual(s.events.filter((e) => e.kind === "dismiss"), [{ kind: "dismiss", reason: "dismissed", minutes: undefined }]);
    assert.equal(s.events.some((e) => e.kind === "earned"), false, "closing is never paid");
    await page.close();
  });

  await test("a visible, focused pill earns its 2-second view", async () => {
    const page = await mountWidget();
    const focused = await page.evaluate(() => document.hasFocus() && document.visibilityState === "visible");
    assert.equal(focused, true, "the test page must be visible and focused");
    await page.waitForFunction(() => window.__mtEvents.some((e) => e.kind === "earned"), null, { timeout: 5_000 });
    const progress = await page.evaluate(() =>
      window.__mtShadow?.querySelector(".mt-progress")?.getAttribute("aria-valuenow"),
    );
    assert.equal(progress, "100");
    const cumulative = await page.evaluate(() => window.__mtWidget.timer.cumulativeMs);
    assert.ok(cumulative >= 2_000, `accrued ${cumulative} ms`);
    await page.close();
  });

  await test("a pill scrolled out of view does not accrue time", async () => {
    const page = await mountWidget();
    await page.evaluate(() => document.getElementById("after")?.scrollIntoView());
    await page.waitForTimeout(150); // let the IntersectionObserver report
    const start = await page.evaluate(() => window.__mtWidget.timer.cumulativeMs);
    await page.waitForTimeout(2_500);
    const end = await page.evaluate(() => window.__mtWidget.timer.cumulativeMs);
    assert.ok(end - start < 50, `accrued ${end - start} ms while out of view`);
    assert.equal(
      (await state(page)).events.some((e) => e.kind === "earned"),
      false,
      "an off-screen pill must not earn",
    );
    // Scrolling back resumes from the saved total rather than resetting.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => window.__mtEvents.some((e) => e.kind === "earned"), null, { timeout: 5_000 });
    await page.close();
  });
} finally {
  await browser.close();
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
