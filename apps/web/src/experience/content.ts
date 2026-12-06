import type { PlatformId } from "@meantime/shared";

// Bundled with the app (720px WebP, 20-90 KB each) so the rewards page never
// waits on a third-party image host. Tee, hoodie and stickers are transparent
// cutouts; the untouched originals live in apps/web/originals/rewards/.
export const products = {
  desk: "/rewards/desk.webp",
  tee: "/rewards/tee.webp",
  hoodie: "/rewards/hoodie.webp",
  stickers: "/rewards/stickers.webp",
};

/**
 * The example ad shown before an advertiser's own creative exists. Tidewell is
 * fictional (the .example domain is reserved), so previews never borrow a real
 * brand.
 */
export const defaultCreative = {
  headline: "Plan your week in five calm minutes.",
  description: "Tidewell turns scattered to-dos into one quiet daily list. Free for personal use.",
  cta: "Try Tidewell",
  url: "https://tidewell.example",
  logo: null,
};

/** Display names used by the reference UI. */
export const platforms = ["ChatGPT", "Claude", "Gemini", "DeepSeek", "Grok"] as const;

export const PLATFORM_ID_BY_LABEL: Record<string, PlatformId> = {
  ChatGPT: "openai",
  Claude: "claude",
  Gemini: "gemini",
  DeepSeek: "deepseek",
  Grok: "grok",
};

export const PLATFORM_LABEL_BY_ID: Record<string, string> = {
  openai: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  grok: "Grok",
};

/** Coarse geo clusters are the only geography the product stores. */
export const GEO_CLUSTERS = [
  "NA-EAST",
  "NA-WEST",
  "EU-WEST",
  "EU-CENTRAL",
  "EU-EAST",
  "APAC-EAST",
  "APAC-SE",
  "LATAM",
  "AF-NORTH",
  "XX-UNKNOWN",
];
