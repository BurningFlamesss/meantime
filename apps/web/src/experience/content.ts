import type { PlatformId } from "@meantime/shared";

export const products = {
  desk: "/assets/deskmatandkeychain.png",
  tee: "https://static.prod-images.emergentagent.com/jobs/4e80ae4e-8dfc-4a76-bc6e-9d96d5520c47/images/e2892d96bbabb7a58f379579a90f8df74a655dd046dd2fdb6d509d9b67e9ce82.jpeg",
  hoodie: "https://static.prod-images.emergentagent.com/jobs/4e80ae4e-8dfc-4a76-bc6e-9d96d5520c47/images/a52daec956a2396da5bde4867d00469462a253dbc02778a65d902f3f1dba708a.jpeg",
  stickers: "https://static.prod-images.emergentagent.com/jobs/4e80ae4e-8dfc-4a76-bc6e-9d96d5520c47/images/02894c4cfacbb9e2964f6bdcc5046dd429470c503e323f15782b8a86cffb626f.jpeg",
};

export const defaultCreative = {
  headline: "Your next big idea deserves a better workflow.",
  description: "Meet Linear. A little less friction. A lot more momentum.",
  cta: "Meet Linear",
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
