import { defineConfig } from "wxt";

export default defineConfig({
  modules: [],
  manifest: {
    name: "MeanTime",
    description:
      "Text-only micro-ads shown during AI wait time. You control them, and you keep 55% of the revenue.",
    version: "0.1.0",
    permissions: ["storage", "alarms", "idle"],
    host_permissions: [
      "https://api.meantime.example/*",
      "http://localhost:3001/*",
    ],
    content_security_policy: {
      extension_pages:
        "script-src 'self'; object-src 'self'; connect-src 'self' https://api.meantime.example http://localhost:3001",
    },
    // The /extension depiction page: opened from the popup footer link and
    // linkable from the web app. Extension pages only — no new permissions.
    web_accessible_resources: [
      {
        resources: ["depiction.html"],
        matches: ["http://localhost:3000/*", "https://*.meantime.example/*"],
      },
    ],
  },
});
