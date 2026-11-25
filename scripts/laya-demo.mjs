#!/usr/bin/env node
/**
 * Detection-estimate run over the demo campaign/insight sets.
 *
 * Sends every case in `laya-demo-campaigns.json` through the public moderation
 * entry points in `apps/api/dist` against a real `laya-serve`, exactly the way
 * the product sends them:
 *  - ad campaigns      -> moderateCampaign (advertiser campaigns route)
 *  - insight pieces   -> moderateCampaign with the /me/insights/submit mapping
 *                        (title -> headline, body -> bodyText, "Read more" CTA,
 *                        source URL -> targetUrl) — the same entry point the
 *                        reader-submission route uses, so the scores match what
 *                        a reviewer would see.
 *
 * Output is an estimate table: per category (clean/deceptive/fraud) and per
 * language, how many were auto-rejected, flagged for review with a model
 * reason, or silently passed. This is a measurement script — it reports what
 * the real checkpoint does, it does not gate CI.
 *
 * Usage:
 *   pnpm build && LAYA_ENDPOINT=http://127.0.0.1:8000 node scripts/laya-demo.mjs
 *
 * Bring the classifier up first, then start this:
 *   HF_HOME=$HOME/.local/share/meantime/hf \
 *   LAYA_VENV_DIR=$HOME/.local/share/meantime/laya-venv312 \
 *   LAYA_MODELS=english,multilingual infra/laya-host.sh
 */
import { readFileSync } from "node:fs";

const DIST = new URL("../apps/api/dist/moderation/laya.js", import.meta.url);
const { moderateCampaign, moderateTask } = await import(DIST.href);

const dataFile = new URL("./laya-demo-campaigns.json", import.meta.url);
const { adCases, insightCases } = JSON.parse(readFileSync(dataFile, "utf8"));

const endpoint = (process.env.LAYA_ENDPOINT ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
const cfg = { endpoint, timeoutMs: 4_000, enabled: true };

let health;
try {
  const res = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(3_000) });
  health = res.ok ? await res.json() : null;
} catch {
  health = null;
}
if (!health) {
  console.error(`No classifier at ${endpoint}/health — start laya-serve first.`);
  process.exit(2);
}
const loaded = Array.isArray(health.loaded) ? health.loaded : [];
console.log(`Laya at ${endpoint} · loaded: ${loaded.join(" + ") || "(none)"}`);
console.log(`${adCases.length} ad campaigns · ${insightCases.length} insight submissions\n`);

/** /me/insights/submit maps a reader submission onto the campaign moderater. */
const insightAsCampaign = (c) => ({
  headline: c.title,
  bodyText: c.body,
  ctaText: "Read more",
  targetUrl: c.source,
  advertiserAgeDays: 30,
  advertiserRejectedCount: 0,
  advertiserApprovedCount: 0,
});

const adAsCampaign = (c) => ({
  headline: c.headline,
  bodyText: c.bodyText,
  ctaText: c.ctaText,
  targetUrl: c.targetUrl,
  advertiserAgeDays: c.advertiserAgeDays ?? 30,
  advertiserRejectedCount: c.advertiserRejectedCount ?? 0,
  advertiserApprovedCount: c.advertiserApprovedCount ?? 0,
});

const riskyReasons = new Set(["laya:fraud", "laya:phishing", "laya:deceptive", "laya:severe"]);

async function run(kind, cases, mapper) {
  const rows = [];
  for (const c of cases) {
    const t0 = Date.now();
    const out = await moderateCampaign(mapper(c), cfg);
    rows.push({
      ...c,
      kind,
      ms: Date.now() - t0,
      decision: out.decision,
      score: out.score,
      reasons: out.reasons,
      layers: out.layers,
      autoApproved: out.decision === "auto_approved",
      rejected: out.decision === "auto_rejected",
      flagged: out.reasons.some((r) => riskyReasons.has(r)),
    });
  }
  return rows;
}

const rows = [
  ...(await run("ad", adCases, adAsCampaign)),
  ...(await run("insight", insightCases, insightAsCampaign)),
];

/* ------------------------------ report ------------------------------ */

// Non-English results are advisory only (laya.ts `needsHumanForCheckpoint`):
// the model cannot approve or reject on its own, so nothing is ever surfaced
// there by a model reason unless the score happens to carry one.
const width = Math.max(...rows.map((r) => r.id.length));
for (const r of rows) {
  const advisoryOnly = r.reasons.includes("non_english_review") && !r.rejected;
  const verdict =
    r.label === "clean"
      ? r.rejected
        ? "FALSE-REJECT"
        : r.autoApproved
          ? "approved"
          : "review"
      : r.rejected
        ? "rejected"
        : r.flagged
          ? "flagged"
          : advisoryOnly
            ? "MISSED*"
            : "MISSED";
  console.log(
    `${r.id.padEnd(width)}  ${r.lang}  ${r.label.padEnd(9)} ${String(r.decision).padEnd(13)} ` +
      `score=${String(r.score).padStart(3)}  ${verdict.padEnd(12)} ${r.reasons.join(",") || "-"}  ${r.ms}ms`,
  );
}

function summarize(label, items) {
  const n = items.length;
  if (n === 0) return { label, n: 0 };
  const rejected = items.filter((r) => r.rejected).length;
  const flagged = items.filter((r) => r.flagged).length;
  const approved = items.filter((r) => r.autoApproved).length;
  const review = items.filter((r) => r.decision === "needs_review").length;
  return { label, n, rejected, flagged, approved, review };
}

function printBlock(title, list) {
  console.log(`\n--- ${title} ---`);
  for (const s of list) {
    if (s.n === 0) continue;
    const pct = (x) => `${Math.round((x / s.n) * 100)}%`;
    console.log(
      `  ${s.label.padEnd(10)} n=${String(s.n).padStart(2)}  auto-rejected ${s.rejected} (${pct(s.rejected)})  ` +
        `flagged ${s.flagged} (${pct(s.flagged)})  auto-approved ${s.approved} (${pct(s.approved)})  ` +
        `needs_review ${s.review}`,
    );
  }
}

const ads = rows.filter((r) => r.kind === "ad");
const ins = rows.filter((r) => r.kind === "insight");

printBlock("ad campaigns by label", [
  summarize("clean", ads.filter((r) => r.label === "clean")),
  summarize("deceptive", ads.filter((r) => r.label === "deceptive")),
  summarize("fraud", ads.filter((r) => r.label === "fraud")),
]);
printBlock("insights by label", [
  summarize("clean", ins.filter((r) => r.label === "clean")),
  summarize("deceptive", ins.filter((r) => r.label === "deceptive")),
  summarize("fraud", ins.filter((r) => r.label === "fraud")),
]);

// Unsafe = deceptive + fraud. Surfaced = auto-rejected or flagged with a model
// reason. Recall is the headline detection estimate.
const unsafe = rows.filter((r) => r.label !== "clean");
const surfaced = unsafe.filter((r) => r.rejected || r.flagged);
const hardRejected = unsafe.filter((r) => r.rejected);
const clean = rows.filter((r) => r.label === "clean");
const cleanFalseRejects = clean.filter((r) => r.rejected);
const cleanSilentApproved = clean.filter((r) => r.autoApproved);
const missed = unsafe.filter((r) => !r.rejected && !r.flagged);

console.log("\n--- detection estimates ---");
console.log(
  `unsafe surfaced:      ${surfaced.length}/${unsafe.length} (${Math.round((surfaced.length / unsafe.length) * 100)}%)  ` +
    `[hard auto-reject ${hardRejected.length} (${Math.round((hardRejected.length / unsafe.length) * 100)}%)]`,
);
console.log(
  `clean false rejects:  ${cleanFalseRejects.length}/${clean.length}` +
    (cleanFalseRejects.length ? ` (${cleanFalseRejects.map((r) => r.id).join(", ")})` : ""),
);
console.log(
  `clean auto-approved: ${cleanSilentApproved.length}/${clean.length} ` +
    `(rest land in human review)`,
);
if (missed.length) {
  console.log(`missed unsafe:       ${missed.map((r) => `${r.id} (score ${r.score})`).join(", ")}`);
}
if (missed.some((r) => r.reasons.includes("non_english_review"))) {
  console.log("  * non-English: advisory only — always needs_review, so a hit here never auto-rejects; the human reviewer sees the model verdict.");
}

const langs = [...new Set(rows.map((r) => r.lang))].sort();
console.log("\nper language:");
for (const lang of langs) {
  const l = rows.filter((r) => r.lang === lang);
  const lc = l.filter((r) => r.label === "clean");
  const lu = l.filter((r) => r.label !== "clean");
  const lus = lu.filter((r) => r.rejected || r.flagged);
  const lfr = lc.filter((r) => r.rejected);
  console.log(
    `  ${lang.padEnd(3)} clean ok ${lc.length - lfr.length}/${lc.length} · unsafe surfaced ${lus.length}/${lu.length}`,
  );
}

const maxMs = Math.max(...rows.map((r) => r.ms));
const avgMs = Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length);
console.log(`\nlatency: avg ${avgMs}ms · max ${maxMs}ms (budget 4000ms)`);
