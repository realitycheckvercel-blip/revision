import { recallProbability } from "./memory";
import { today } from "./storage/local";
import type { Item } from "./types";

export type Bucket = "solid" | "shaky" | "weak" | "untested";

/**
 * Buckets are a readable view of one underlying number — the probability you
 * would recall the item right now. They are presentation, not state, so they
 * can never drift out of sync with the schedule.
 */
export function bucketOf(item: Item, onDate: string = today()): Bucket {
  if (item.lastReviewedAt === null) return "untested";
  const p = recallProbability(item, onDate);
  if (p >= 0.8) return "solid";
  if (p >= 0.5) return "shaky";
  return "weak";
}

export const BUCKET_ORDER: Bucket[] = ["solid", "shaky", "weak", "untested"];

export const BUCKET_LABEL: Record<Bucket, string> = {
  solid: "Solid",
  shaky: "Shaky",
  weak: "Weak",
  untested: "Untested",
};

/**
 * Diverging scale: teal pole, hueless midpoint, vermillion pole. Validated for
 * protan/deutan/tritan separation against both surfaces. Untested carries no
 * hue at all — it is absence of data, drawn as a hatch.
 */
export const BUCKET_COLOR: Record<Bucket, string> = {
  solid: "var(--solid)",
  shaky: "var(--shaky)",
  weak: "var(--weak)",
  untested: "transparent",
};

export const isHollow = (bucket: Bucket) => bucket === "untested";

export const BUCKET_HINT: Record<Bucket, string> = {
  solid: "80%+ chance you recall it today",
  shaky: "50-80% — fading",
  weak: "under 50% — effectively gone",
  untested: "captured but never checked",
};

export function formatProbability(p: number): string {
  return `${Math.round(p * 100)}%`;
}
