/**
 * Build mode for the web app.
 *
 * `VITE_APP_MODE` picks it explicitly; otherwise `vite dev` is development and
 * `vite build` is production. Development keeps the testing aids (sample
 * labels, simulation badges, local-only shortcuts). Production removes them so
 * a visitor never sees test copy, filler figures or placeholder earnings.
 */
type AppMode = "development" | "production";

const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env ?? {};

function resolveMode(): AppMode {
  const explicit = env.VITE_APP_MODE;
  if (explicit === "development" || explicit === "production") return explicit;
  return env.DEV === true ? "development" : "production";
}

export const APP_MODE: AppMode = resolveMode();
export const IS_DEV_MODE = APP_MODE === "development";

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

/** The documentation site. Production serves it from its own subdomain. */
// The Vite dev server builds and serves the docs itself under /docs (see
// docs-dev.ts), so local development needs one URL. A development-mode *build*
// has no such server and falls back to a standalone docs dev server.
export const DOCS_URL = trimSlash(
  typeof env.VITE_DOCS_URL === "string" && env.VITE_DOCS_URL
    ? env.VITE_DOCS_URL
    : env.DEV === true
      ? "/docs"
      : IS_DEV_MODE
        ? "http://docs.localhost:3002"
        : "https://docs.meantime.tech",
);

export function docsUrl(path = ""): string {
  return `${DOCS_URL}${path.startsWith("/") || path === "" ? path : `/${path}`}`;
}

/**
 * The admin console, on its own subdomain: admin.meantime.tech in production,
 * admin.localhost:3000 on the dev server. Locally the link stays `/admin`
 * because the port is not known here; a full page load of it is redirected to
 * the admin host (admin-host-dev.ts), so link to it with a plain <a>, not a
 * router <Link>.
 */
export const ADMIN_URL = trimSlash(
  typeof env.VITE_ADMIN_URL === "string" && env.VITE_ADMIN_URL
    ? env.VITE_ADMIN_URL
    : IS_DEV_MODE
      ? "/admin"
      : "https://admin.meantime.tech",
);

export function adminUrl(): string {
  return ADMIN_URL;
}

/**
 * The main site, for links out of the admin subdomain: a relative "/" there
 * would land back on the console.
 */
export const SITE_URL = trimSlash(
  typeof env.VITE_SITE_URL === "string" && env.VITE_SITE_URL
    ? env.VITE_SITE_URL
    : IS_DEV_MODE
      ? ""
      : "https://meantime.tech",
);

export function siteUrl(path = "/"): string {
  const rest = path.startsWith("/") ? path : `/${path}`;
  if (SITE_URL) return `${SITE_URL}${rest}`;
  // Locally the console is served on admin.localhost (admin-host-dev.ts); the
  // site is the same host without the prefix. Call after mount: the server
  // render cannot see the host.
  if (typeof window !== "undefined" && window.location.hostname.startsWith("admin.")) {
    const { protocol, host } = window.location;
    return `${protocol}//${host.replace(/^admin\./, "")}${rest}`;
  }
  return rest;
}
