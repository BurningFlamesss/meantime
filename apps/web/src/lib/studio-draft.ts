/**
 * The studio's unsaved new campaign, kept in this browser so a reload, a
 * crash or a wander to another page does not throw away a half-written ad.
 * Saved campaigns live on the server; this only holds one that has never
 * been saved. Signing out removes it, so the next person at a shared
 * machine does not open someone else's copy.
 */
const STORAGE_KEY = "mt_studio_draft";
/** A draft older than this is stale enough to start over rather than restore. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface StudioDraftVariant {
  headline: string;
  description: string;
  cta: string;
}

export interface StudioDraft {
  name: string;
  variants: StudioDraftVariant[];
  topics: string[];
  bid: number;
  budget: number;
  totalCap: number | null;
  url: string;
  logo: string | null;
  duration_seconds: number;
  countries: string[];
}

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);

function asVariant(value: unknown): StudioDraftVariant | null {
  if (typeof value !== "object" || value === null) return null;
  const { headline, description, cta } = value as Record<string, unknown>;
  return isString(headline) && isString(description) && isString(cta) ? { headline, description, cta } : null;
}

/** Storage is written by an older build or edited by hand as easily as by this one. */
function asDraft(value: unknown): StudioDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.variants) || v.variants.length === 0) return null;
  const variants = v.variants.map(asVariant);
  if (variants.some((variant) => variant === null)) return null;
  const totalCap = v.totalCap === null ? null : isNumber(v.totalCap) ? v.totalCap : undefined;
  const logo = v.logo === null ? null : isString(v.logo) ? v.logo : undefined;
  if (
    !isString(v.name) ||
    !isStringList(v.topics) ||
    !isNumber(v.bid) ||
    !isNumber(v.budget) ||
    totalCap === undefined ||
    !isString(v.url) ||
    logo === undefined ||
    !isNumber(v.duration_seconds) ||
    !isStringList(v.countries)
  ) {
    return null;
  }
  return {
    name: v.name,
    variants: variants.filter((variant): variant is StudioDraftVariant => variant !== null),
    topics: v.topics,
    bid: v.bid,
    budget: v.budget,
    totalCap,
    url: v.url,
    logo,
    duration_seconds: v.duration_seconds,
    countries: v.countries,
  };
}

export function readStudioDraft(): StudioDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const stored: unknown = JSON.parse(raw);
    if (typeof stored !== "object" || stored === null) throw new Error("bad draft");
    const { savedAt, draft } = stored as { savedAt?: unknown; draft?: unknown };
    const parsed = asDraft(draft);
    if (!parsed || !isNumber(savedAt) || Date.now() - savedAt > MAX_AGE_MS) throw new Error("stale draft");
    return parsed;
  } catch {
    clearStudioDraft();
    return null;
  }
}

export function writeStudioDraft(draft: StudioDraft): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), draft }));
  } catch {
    // Storage full or blocked: the draft is not kept, and the page works as before.
  }
}

export function clearStudioDraft(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear when storage is blocked.
  }
}
