// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

// Served from its own subdomain (docs.meantime.tech) as a static build.
// DOCS_SITE lets a staging deploy point canonical URLs somewhere else.
const site = process.env.DOCS_SITE ?? "https://docs.meantime.tech";
const appUrl = process.env.DOCS_APP_URL ?? "https://meantime.tech";
// The web dev server builds this site under /docs on :3000 (apps/web/docs-dev.ts)
// and sets DOCS_BASE and DOCS_OUT_DIR; standalone and production builds stay at
// the root in dist/. Content links between pages are therefore relative
// (`../rewards/`): Astro does not add the base to links written in Markdown.
const base = (process.env.DOCS_BASE ?? "/").replace(/\/+$/, "") || "/";
const outDir = process.env.DOCS_OUT_DIR || "./dist";

export default defineConfig({
  site,
  base,
  outDir,
  server: { port: 3002 },
  integrations: [
    starlight({
      title: "MeanTime docs",
      description:
        "How MeanTime turns AI wait time into text-only micro-ads and insights, and how members, advertisers and operators use it.",
      customCss: ["./src/styles/theme.css"],
      favicon: "/favicon.svg",
      lastUpdated: false,
      pagination: true,
      social: [{ icon: "external", label: "Open the MeanTime app", href: appUrl }],
      sidebar: [
        {
          label: "Start",
          items: [
            { label: "Introduction", slug: "index" },
            { label: "Install the extension", slug: "start/install" },
            { label: "Supported sites and placements", slug: "start/sites" },
          ],
        },
        {
          label: "Earning",
          items: [
            { label: "Verified views", slug: "earning/verified-views" },
            { label: "Rewards and referrals", slug: "earning/rewards" },
            { label: "Tasks and challenges", slug: "earning/tasks" },
            { label: "Payouts", slug: "earning/payouts" },
            { label: "Insights", slug: "earning/insights" },
          ],
        },
        {
          label: "Advertisers",
          items: [
            { label: "Campaigns", slug: "advertisers/campaigns" },
            { label: "Moderation", slug: "advertisers/moderation" },
          ],
        },
        {
          label: "Platform",
          items: [
            { label: "Privacy", slug: "platform/privacy" },
            { label: "Self-hosting", slug: "platform/self-hosting" },
            { label: "Dev and prod modes", slug: "platform/modes" },
            { label: "Deploying the subdomains", slug: "platform/deployment" },
            { label: "API reference", slug: "platform/api" },
          ],
        },
      ],
    }),
  ],
});
