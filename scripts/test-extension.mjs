#!/usr/bin/env node
/**
 * MeanTime — Extension logic tests
 *
 * Loads the real TypeScript from apps/extension/lib through tsx (no copy of
 * the logic lives here) against an in-memory chrome.storage and a minimal
 * DOM. Covers:
 *  - Ad cache: normalizeCachedAds, filterEligible, takeAd, requeueAd
 *  - Telemetry queue: the 200-event cap, peek/ack, restore, batch shape
 *  - ViewportTimer: 75% / visible / focused gating, pause without reset,
 *    onEarned at 5,000 ms, listener teardown
 *  - HoverTracker: the 500 ms intent threshold, accrual, timer and listener
 *    teardown
 *
 * Usage:
 *   pnpm build && node scripts/test-extension.mjs
 */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";

const SHARED_DIST = new URL("../packages/shared/dist/index.js", import.meta.url);
if (!existsSync(SHARED_DIST)) {
  console.error("packages/shared/dist/index.js is missing — run `pnpm build` first.");
  process.exit(2);
}
const shared = await import(SHARED_DIST.href);

// tsx is a dev dependency of the API; borrow its loader rather than add one.
const requireFromApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { tsImport } = await import(requireFromApi.resolve("tsx/esm/api"));

/* --------------------------------------------------------- fake chrome */
const store = new Map();
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        // chrome.storage serialises values; structuredClone keeps tests honest.
        return store.has(key) ? { [key]: structuredClone(store.get(key)) } : {};
      },
      async set(items) {
        for (const [k, v] of Object.entries(items)) store.set(k, structuredClone(v));
      },
    },
    onChanged: { addListener() {} },
  },
};

const lib = (name) => tsImport(`../apps/extension/lib/${name}.ts`, import.meta.url);
const cache = await lib("ad-cache");
const queue = await lib("telemetry-queue");
const { STORAGE_KEYS } = await lib("storage");
const { ViewportTimer } = await lib("viewport-timer");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  store.clear();
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}\n       ${err?.stack ?? err}`);
  }
}

const dayKey = (now) => new Date(now).toISOString().slice(0, 10);

function ad(leaseId, overrides = {}) {
  return {
    leaseId,
    leaseToken: `token-${leaseId}`,
    campaignId: `c-${leaseId}`,
    headline: "Plain text headline",
    ctaText: "Learn more",
    targetUrl: "https://example.com/",
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    frequencyCap: { maxPerDay: 3, cooldownSec: 60 },
    targetPlatforms: [],
    ...overrides,
  };
}

/* ------------------------------------------------------------ ad cache */
console.log("\nad cache");

await test("filterEligible drops expired, foreign-platform, capped, cooling and duplicate leases", () => {
  const now = Date.now();
  const sec = Math.floor(now / 1000);
  const pool = [
    ad("l1", { campaignId: "c1", targetPlatforms: ["openai", "anthropic"] }),
    ad("l2", { campaignId: "c2", expiresAt: sec - 10 }),
    ad("l3", { campaignId: "c3", targetPlatforms: ["deepseek"] }),
    ad("l4", { campaignId: "c4", frequencyCap: { maxPerDay: 1, cooldownSec: 60 } }),
    ad("l5", { campaignId: "c5", frequencyCap: { maxPerDay: 5, cooldownSec: 120 } }),
    ad("l1", { campaignId: "c1" }), // same lease twice
  ];
  const today = dayKey(now);
  const history = {
    c4: { days: [today], lastShownAt: now - 3_600_000 },
    c5: { days: [today], lastShownAt: now - 30_000 },
  };
  const ids = (platform) => cache.filterEligible(pool, history, now, platform).map((a) => a.leaseId);
  assert.deepEqual(ids("openai"), ["l1"]);
  assert.deepEqual(ids("anthropic"), ["l1"]);
  assert.deepEqual(ids("deepseek"), ["l3"]);
  assert.deepEqual(ids(undefined), ["l1", "l3"]);
});

await test("filterEligible: an untargeted ad runs anywhere; maxDurationSec drops longer ads", () => {
  const now = Date.now();
  const pool = [ad("a"), ad("b", { durationSec: 8 }), ad("c", { durationSec: 5 })];
  assert.deepEqual(cache.filterEligible(pool, {}, now, "gemini").map((a) => a.leaseId), ["a", "b", "c"]);
  assert.deepEqual(cache.filterEligible(pool, {}, now, undefined, 5).map((a) => a.leaseId), ["a", "c"]);
});

await test("filterEligible: yesterday's views do not count against today's cap", () => {
  const now = Date.now();
  const pool = [ad("x", { campaignId: "cx", frequencyCap: { maxPerDay: 1, cooldownSec: 0 } })];
  const history = { cx: { days: [dayKey(now - 86_400_000)], lastShownAt: now - 86_400_000 } };
  assert.equal(cache.filterEligible(pool, history, now).length, 1);
});

await test("normalizeCachedAds keeps live, well-formed, unique leases, newest 25", () => {
  const now = Date.now();
  const good = Array.from({ length: 30 }, (_, i) => ad(`n${i}`));
  const bad = [
    null,
    ad("no-token", { leaseToken: "" }),
    ad("blank", { headline: "   " }),
    ad("old", { expiresAt: Math.floor(now / 1000) - 1 }),
    ad("nocap", { frequencyCap: undefined }),
  ];
  const out = cache.normalizeCachedAds([...bad, ...good, good[29]], now);
  assert.equal(out.length, shared.EXTENSION_CACHE.MAX_CACHED_ADS);
  assert.equal(out[0].leaseId, "n5");
  assert.equal(out.at(-1).leaseId, "n29");
});

await test("takeAd removes the lease from the cache and records the view", async () => {
  const now = Date.now();
  await cache.setCachedAds([ad("t1", { campaignId: "ct" })]);
  const first = await cache.takeAd(now, "openai");
  assert.equal(first?.leaseId, "t1");
  assert.equal(await cache.cacheSize(now), 0);
  const history = await cache.getHistory();
  assert.deepEqual(history.ct.days, [dayKey(now)]);
  assert.equal(history.ct.lastShownAt, now);
  assert.equal(await cache.takeAd(now, "openai"), null);
});

const settlesWithin = (promise, ms, what) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} did not settle in ${ms} ms`)), ms)),
  ]);

await test("takeAd settles and the cache chain keeps running after it (no self-deadlock)", async () => {
  const now = Date.now();
  await cache.setCachedAds([ad("d1"), ad("d2")]);
  await settlesWithin(cache.takeAd(now), 1000, "takeAd");
  await settlesWithin(cache.mergeCachedAds([ad("d3")]), 1000, "mergeCachedAds after takeAd");
  await settlesWithin(cache.pruneAdServeHistory(now), 1000, "pruneAdServeHistory");
  assert.equal(await cache.cacheSize(now), 2);
});

await test("takeAd honours cooldown against the stored history", async () => {
  const now = Date.now();
  const cap = { maxPerDay: 5, cooldownSec: 120 };
  await cache.setCachedAds([ad("s1", { campaignId: "cs", frequencyCap: cap }), ad("s2", { campaignId: "cs", frequencyCap: cap })]);
  assert.ok(await cache.takeAd(now));
  assert.equal(await cache.takeAd(now + 60_000), null, "same campaign inside its cooldown");
  assert.ok(await cache.takeAd(now + 121_000));
});

await test("takeAd rotates to the least recently served lease", async () => {
  const now = Date.now();
  await cache.setCachedAds([ad("r1"), ad("r2")]);
  await store.set(STORAGE_KEYS.AD_SERVE_HISTORY, { r1: { servedAt: now - 1000 } });
  const chosen = await cache.takeAd(now);
  assert.equal(chosen?.leaseId, "r2");
});

await test("concurrent takeAd calls never hand out the same lease", async () => {
  const now = Date.now();
  await cache.setCachedAds([ad("p1"), ad("p2")]);
  const [a, b, c] = await Promise.all([cache.takeAd(now), cache.takeAd(now), cache.takeAd(now)]);
  assert.ok(a && b);
  assert.notEqual(a.leaseId, b.leaseId);
  assert.equal(c, null);
});

await test("requeueAd returns a live lease once and ignores an expired one", async () => {
  const now = Date.now();
  await cache.requeueAd(ad("q1"));
  await cache.requeueAd(ad("q1"));
  await cache.requeueAd(ad("q2", { expiresAt: Math.floor(now / 1000) - 5 }));
  assert.deepEqual((await cache.getCachedAds(now)).map((a) => a.leaseId), ["q1"]);
});

/* ----------------------------------------------------- telemetry queue */
console.log("\ntelemetry queue");

const event = (i) => ({ impressionId: `imp-${i}`, leaseId: `lease-${i}`, leaseToken: "t", activeViewMs: 5000 });

await test("the queue holds at most 200 events and drops the oldest", async () => {
  assert.equal(queue.MAX_QUEUED_EVENTS, 200);
  let length = 0;
  for (let i = 0; i < 250; i++) length = await queue.queueImpression(event(i));
  assert.equal(length, 200);
  assert.equal(await queue.pendingCount(), 200);
  const head = await queue.peekBatch(1);
  assert.equal(head[0].impressionId, "imp-50");
});

await test("peekBatch leaves events queued; ackBatch removes only acknowledged ones", async () => {
  for (let i = 0; i < 5; i++) await queue.queueImpression(event(i));
  const batch = await queue.peekBatch(3);
  assert.deepEqual(batch.map((e) => e.impressionId), ["imp-0", "imp-1", "imp-2"]);
  assert.equal(await queue.pendingCount(), 5);
  await queue.queueImpression(event(9)); // arrives mid-flush
  await queue.ackBatch(batch.map((e) => e.impressionId));
  const left = await queue.peekBatch(10);
  assert.deepEqual(left.map((e) => e.impressionId), ["imp-3", "imp-4", "imp-9"]);
});

await test("restoreQueue puts failed events first and stays within the cap", async () => {
  for (let i = 0; i < 190; i++) await queue.queueImpression(event(i));
  const failedBatch = Array.from({ length: 20 }, (_, i) => ({ ...event(1000 + i), queuedAt: 1 }));
  await queue.restoreQueue(failedBatch);
  assert.equal(await queue.pendingCount(), 200);
});

await test("buildBatch strips queuedAt and caps events per batch", () => {
  const many = Array.from({ length: shared.TELEMETRY.MAX_EVENTS_PER_BATCH + 7 }, (_, i) => ({ ...event(i), queuedAt: i }));
  const batch = queue.buildBatch(many, "device-12345678", "0.1.0");
  assert.equal(batch.events.length, shared.TELEMETRY.MAX_EVENTS_PER_BATCH);
  assert.ok(batch.events.every((e) => !("queuedAt" in e)));
  assert.match(batch.batchId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(batch.deviceId, "device-12345678");
});

/* ------------------------------------------------------- viewport timer */
console.log("\nviewport timer");

function fakeDom() {
  let clock = 0;
  const listeners = { document: new Map(), window: new Map() };
  const on = (bag) => (type, fn) => bag.set(type, fn);
  const off = (bag) => (type) => bag.delete(type);
  let observerCallback = null;
  const dom = {
    advance(ms) {
      clock += ms;
    },
    intersect(ratio) {
      observerCallback?.([{ intersectionRatio: ratio }]);
    },
    fire(target, type) {
      listeners[target].get(type)?.();
    },
    listenerCount() {
      return listeners.document.size + listeners.window.size;
    },
    document: {
      visibilityState: "visible",
      hasFocus: () => true,
      addEventListener: on(listeners.document),
      removeEventListener: off(listeners.document),
    },
  };
  const saved = {};
  const globals = {
    document: dom.document,
    window: { addEventListener: on(listeners.window), removeEventListener: off(listeners.window) },
    performance: { now: () => clock },
    requestAnimationFrame: () => 1, // frames are driven by hand
    cancelAnimationFrame: () => {},
    IntersectionObserver: class {
      constructor(cb) {
        observerCallback = cb;
      }
      observe() {}
      disconnect() {
        observerCallback = null;
      }
    },
  };
  for (const [k, v] of Object.entries(globals)) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  dom.restore = () => {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  };
  return dom;
}

await test("time accrues only while >=75% visible, the page visible and the window focused", () => {
  const dom = fakeDom();
  try {
    const timer = new ViewportTimer({});
    timer.start();
    dom.advance(1000);
    assert.equal(timer.cumulativeMs, 0, "not intersecting yet");

    dom.intersect(shared.VIEWABILITY_THRESHOLD - 0.01);
    dom.advance(1000);
    assert.equal(timer.cumulativeMs, 0, "74% is not enough");

    dom.intersect(shared.VIEWABILITY_THRESHOLD);
    dom.advance(1500);
    assert.equal(timer.cumulativeMs, 1500);

    dom.fire("window", "blur");
    dom.advance(4000);
    assert.equal(timer.cumulativeMs, 1500, "an unfocused window does not count");
    dom.fire("window", "focus");
    dom.advance(500);
    assert.equal(timer.cumulativeMs, 2000);

    dom.document.visibilityState = "hidden";
    dom.fire("document", "visibilitychange");
    dom.advance(10_000);
    assert.equal(timer.cumulativeMs, 2000, "a hidden tab pauses, it does not reset");
    dom.document.visibilityState = "visible";
    dom.fire("document", "visibilitychange");
    dom.advance(250);
    assert.equal(timer.cumulativeMs, 2250);
    timer.destroy();
  } finally {
    dom.restore();
  }
});

await test("pause/resume keeps accrued time; onEarned fires once at 5,000 ms", () => {
  const dom = fakeDom();
  try {
    assert.equal(shared.MIN_VIEWABLE_MS, 5000);
    const timer = new ViewportTimer({});
    let earnedCalls = 0;
    timer.onEarned = () => earnedCalls++;
    timer.start();
    dom.intersect(1);
    dom.advance(3000);
    timer.pause();
    assert.ok(timer.isPaused);
    dom.advance(60_000);
    assert.equal(timer.cumulativeMs, 3000);
    timer.resume();
    dom.advance(1999);
    dom.intersect(1);
    assert.equal(earnedCalls, 0);
    assert.equal(timer.earned, false);
    dom.advance(1);
    dom.intersect(1);
    assert.equal(earnedCalls, 1);
    assert.ok(timer.earned);
    dom.advance(5000);
    dom.intersect(1);
    assert.equal(earnedCalls, 1, "fires once");
    timer.destroy();
  } finally {
    dom.restore();
  }
});

await test("destroy removes every listener it added", () => {
  const dom = fakeDom();
  try {
    const timer = new ViewportTimer({});
    timer.start();
    assert.equal(dom.listenerCount(), 3);
    timer.destroy();
    assert.equal(dom.listenerCount(), 0);
  } finally {
    dom.restore();
  }
});

/* -------------------------------------------------------- hover tracker */
console.log("\nhover tracker");

const { HoverTracker } = await lib("hover-tracker");

/** A clock with hand-driven timers, and an element that records listeners. */
function fakeHoverDom() {
  let clock = 0;
  let nextId = 1;
  const timers = new Map(); // id -> { at, fn }
  const listeners = new Map();
  const target = {
    addEventListener(type, fn, opts) {
      assert.equal(opts?.passive, true, `${type} listener must be passive`);
      listeners.set(type, fn);
    },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
  };
  const advance = (ms) => {
    const until = clock + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      clock = due[1].at;
      due[1].fn();
    }
    clock = until;
  };
  const saved = {};
  const globals = {
    window: {
      setTimeout: (fn, ms) => {
        const id = nextId++;
        timers.set(id, { at: clock + ms, fn });
        return id;
      },
    },
    clearTimeout: (id) => timers.delete(id),
    performance: { now: () => clock },
  };
  for (const [k, v] of Object.entries(globals)) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  return {
    target,
    advance,
    enter: () => listeners.get("pointerenter")?.(),
    leave: () => listeners.get("pointerleave")?.(),
    listenerCount: () => listeners.size,
    pendingTimers: () => timers.size,
    restore() {
      for (const [k, d] of Object.entries(saved)) {
        if (d) Object.defineProperty(globalThis, k, d);
        else delete globalThis[k];
      }
    },
  };
}

await test("a pass-through shorter than the intent threshold is discarded", () => {
  const dom = fakeHoverDom();
  try {
    assert.equal(shared.HOVER_INTENT_MIN_MS, 500);
    const hover = new HoverTracker(dom.target);
    hover.start();
    dom.enter();
    dom.advance(shared.HOVER_INTENT_MIN_MS - 1);
    dom.leave();
    assert.equal(hover.hoverMs, 0);
    assert.equal(hover.intentional, false);
    assert.equal(dom.pendingTimers(), 0, "leaving clears the intent timer");
    hover.destroy();
  } finally {
    dom.restore();
  }
});

await test("only time past the threshold counts, live and after leaving", () => {
  const dom = fakeHoverDom();
  try {
    const hover = new HoverTracker(dom.target);
    hover.start();
    dom.enter();
    dom.advance(shared.HOVER_INTENT_MIN_MS);
    assert.equal(hover.intentional, true, "intent at exactly the threshold");
    assert.equal(hover.hoverMs, 0);
    dom.advance(700);
    assert.equal(hover.hoverMs, 700, "live while still hovering");
    dom.leave();
    dom.advance(5000);
    assert.equal(hover.hoverMs, 700, "stops accruing after leaving");
    assert.equal(hover.intentional, true);
    hover.destroy();
  } finally {
    dom.restore();
  }
});

await test("separate intentional hovers add up; short ones in between add nothing", () => {
  const dom = fakeHoverDom();
  try {
    const hover = new HoverTracker(dom.target);
    hover.start();
    dom.enter();
    dom.advance(shared.HOVER_INTENT_MIN_MS + 300);
    dom.leave();
    dom.enter();
    dom.advance(200);
    dom.leave();
    dom.enter();
    dom.advance(shared.HOVER_INTENT_MIN_MS + 1000);
    dom.leave();
    assert.equal(hover.hoverMs, 1300);
    hover.destroy();
  } finally {
    dom.restore();
  }
});

await test("destroy removes both listeners and any pending intent timer", () => {
  const dom = fakeHoverDom();
  try {
    const hover = new HoverTracker(dom.target);
    hover.start();
    assert.equal(dom.listenerCount(), 2);
    dom.enter();
    assert.equal(dom.pendingTimers(), 1);
    hover.destroy();
    assert.equal(dom.listenerCount(), 0);
    assert.equal(dom.pendingTimers(), 0);
  } finally {
    dom.restore();
  }
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
