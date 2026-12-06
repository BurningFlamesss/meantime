export interface DemoResponse {
  heading: string;
  body: string;
  points: string[];
  /** True when the prompt matched one of the pinned starters. */
  pinned: boolean;
}

/** The three starters the chat preview offers, in display order. */
export const STARTER_PROMPTS = [
  "Explain APIs simply",
  "Plan a weekend project",
  "Why do LLMs need a cache?",
] as const;

type Pinned = Omit<DemoResponse, "pinned">;

const PINNED: Record<(typeof STARTER_PROMPTS)[number], Pinned> = {
  "Explain APIs simply": {
    heading: "Think of an API as a helpful waiter.",
    body: "You tell the waiter what you want. They carry your request to the kitchen, then bring the answer back. An API does the same thing between two pieces of software: one asks in an agreed format, the other replies in one.",
    points: [
      "Your app sends a request, such as “today’s weather in Lisbon”.",
      "Another service does the work it is good at.",
      "A structured response comes back for your app to use.",
    ],
  },
  "Plan a weekend project": {
    heading: "Pick something you can finish by Sunday night.",
    body: "A good weekend project is small enough to ship and interesting enough to keep you going. Spend Saturday morning on the riskiest part, so the rest of the weekend is polish rather than rescue.",
    points: [
      "Friday: write one sentence describing what “done” looks like.",
      "Saturday: build the core path end to end, however rough.",
      "Sunday: fix the worst rough edge, then share it with one person.",
    ],
  },
  "Why do LLMs need a cache?": {
    heading: "So they don’t re-read the whole conversation for every word.",
    body: "A language model writes one token at a time, and each new token looks back at everything before it. The KV cache stores the attention keys and values already computed for earlier tokens, so each step only does new work.",
    points: [
      "Without a cache, every token would recompute the entire context.",
      "The cache grows with context length, so memory becomes the limit.",
      "Techniques like grouped-query attention shrink it by sharing entries.",
    ],
  },
};

// Variants of the starters people actually type, including the composer's
// default text, resolve to the same pinned answer.
const ALIASES: Record<string, (typeof STARTER_PROMPTS)[number]> = {
  "explain apis like im five": "Explain APIs simply",
  "explain apis like i am five": "Explain APIs simply",
  "explain an api simply": "Explain APIs simply",
  "what is an api": "Explain APIs simply",
  "plan a weekend project for me": "Plan a weekend project",
  "why do llms need a kv cache": "Why do LLMs need a cache?",
  "why do llms need caching": "Why do LLMs need a cache?",
};

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const PINNED_BY_KEY = new Map<string, Pinned>();
for (const prompt of STARTER_PROMPTS) PINNED_BY_KEY.set(normalize(prompt), PINNED[prompt]);
for (const [alias, prompt] of Object.entries(ALIASES)) PINNED_BY_KEY.set(normalize(alias), PINNED[prompt]);

/**
 * The preview answers only its three starters in full. Anything else gets one
 * fixed reply instead of a keyword-guessed answer, so the preview never
 * pretends to be a real assistant.
 */
const GENERIC: Pinned = {
  heading: "Your assistant’s answer appears here.",
  body: "This preview answers its three starter prompts in full. On a real AI site, your assistant writes its own reply in this space while the MeanTime pill fills the wait above it.",
  points: [
    "Try one of the starters for a full sample answer.",
    "The pill only appears while the assistant is thinking.",
    "MeanTime never reads, stores, or sends your prompt.",
  ],
};

export function demoResponse(prompt: string): DemoResponse {
  const hit = PINNED_BY_KEY.get(normalize(prompt));
  return hit ? { ...hit, pinned: true } : { ...GENERIC, pinned: false };
}
