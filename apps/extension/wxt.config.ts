import { defineConfig } from "wxt";

const PRODUCTION_API = "https://api.meantime.tech";
const LOCAL_API = "http://localhost:3001";
const LOCAL_WEB = "http://localhost:3000";

/** The origin of a WXT_*_BASE override, or null when unset or unparseable. */
function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export default defineConfig({
  modules: [],
  // Mirrors lib/mode.ts: WXT_APP_MODE wins, otherwise the dev server is
  // development and `wxt build|zip` is production. A store build must not
  // carry localhost grants: they let the extension talk to whatever listens
  // on the user's machine and draw store review questions.
  manifest: ({ command }) => {
    const explicit = process.env.WXT_APP_MODE;
    const development =
      explicit === "development" || (explicit !== "production" && command === "serve");
    const apiOverride = originOf(process.env.WXT_API_BASE);
    const webOverride = originOf(process.env.WXT_WEB_BASE);

    // A development build reaches only the local API (or its WXT_API_BASE).
    // Granting the live API too let a URL saved in the popup keep a local
    // build pointed at a server that is not running, with no way back short
    // of retyping the URL.
    const apiOrigins = new Set(apiOverride ? [apiOverride] : []);
    apiOrigins.add(development ? LOCAL_API : PRODUCTION_API);

    const pageMatches = new Set(["https://*.meantime.tech/*"]);
    if (development) pageMatches.add(`${LOCAL_WEB}/*`);
    if (webOverride) pageMatches.add(`${webOverride}/*`);

    return {
      name: "MeanTime",
      description:
        "Text-only micro-ads shown during AI wait time. You control them, and you keep 55% of the revenue.",
      version: "0.1.0",
      permissions: ["storage", "alarms", "idle"],
      host_permissions: [...apiOrigins].map((origin) => `${origin}/*`),
      content_security_policy: {
        extension_pages: `script-src 'self'; object-src 'self'; connect-src 'self' ${[...apiOrigins].join(" ")}`,
      },
      // The /extension depiction page: opened from the popup footer link and
      // linkable from the web app. Extension pages only — no new permissions.
      web_accessible_resources: [
        {
          resources: ["depiction.html"],
          matches: [...pageMatches],
        },
      ],
    };
  },
});
