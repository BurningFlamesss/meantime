/**
 * Build mode for the extension. `WXT_APP_MODE` picks it explicitly; otherwise
 * `wxt` (dev server) is development and `wxt build` is production. Production
 * builds keep the page console quiet: the content script runs on third-party
 * AI sites, so diagnostic chatter there is noise for the host page's users.
 */
type AppMode = "development" | "production";

const buildEnv = import.meta.env as unknown as Record<string, string | boolean | undefined>;

function resolveMode(): AppMode {
  const explicit = buildEnv.WXT_APP_MODE;
  if (explicit === "development" || explicit === "production") return explicit;
  return buildEnv.DEV === true ? "development" : "production";
}

export const APP_MODE: AppMode = resolveMode();
export const IS_DEV_MODE = APP_MODE === "development";

/** Diagnostic log that only prints in development builds. */
export function debugLog(...args: unknown[]): void {
  if (IS_DEV_MODE) console.info(...args);
}
