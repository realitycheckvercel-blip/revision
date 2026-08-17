import type { Item } from "./types";

/**
 * Stops the same topic becoming a new card every time you read about it again.
 *
 * Without this, three evenings on "severity vs priority" produce three separate
 * items that each need reviewing, and the confidence map counts one concept as
 * three — which quietly makes the whole map lie.
 */

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "of", "in", "on", "for", "to", "vs", "versus",
  "with", "is", "are", "how", "what", "why", "using", "use", "basics", "intro",
  "introduction", "tutorial", "guide", "part", "notes",
]);

export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(label: string): Set<string> {
  return new Set(
    normalizeLabel(label)
      .split(" ")
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w)),
  );
}

/** Overlap of the two token sets, 0..1. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;

  let shared = 0;
  ta.forEach((t) => {
    if (tb.has(t)) shared += 1;
  });

  // Compared against the smaller set, so "Severity vs Priority" still matches
  // "Severity and Priority in bug reporting" rather than being diluted by length.
  return shared / Math.min(ta.size, tb.size);
}

const MATCH_THRESHOLD = 0.65;

export function findExisting(label: string, existing: Item[]): Item | null {
  const norm = normalizeLabel(label);

  const exact = existing.find((i) => normalizeLabel(i.label) === norm);
  if (exact) return exact;

  let best: Item | null = null;
  let bestScore = MATCH_THRESHOLD;
  for (const item of existing) {
    const score = similarity(label, item.label);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

export interface DedupeResult<T> {
  fresh: T[];
  /** Items that already existed, paired with the incoming version. */
  repeats: Array<{ existing: Item; incoming: T }>;
}

export function splitNewFromRepeat<T extends { label: string }>(
  incoming: T[],
  existing: Item[],
): DedupeResult<T> {
  const fresh: T[] = [];
  const repeats: Array<{ existing: Item; incoming: T }> = [];

  // Track within this batch too — one dump can mention a topic twice.
  const accepted: Item[] = [...existing];

  for (const candidate of incoming) {
    const match = findExisting(candidate.label, accepted);
    if (match) {
      repeats.push({ existing: match, incoming: candidate });
    } else {
      fresh.push(candidate);
      accepted.push({ label: candidate.label } as Item);
    }
  }

  return { fresh, repeats };
}

/**
 * Seeing a topic again is evidence, not a fresh start — so the schedule is left
 * alone and only the body is enriched when the new pass adds detail.
 */
export function reinforce(existing: Item, incomingBody: string): Item {
  const addsDetail =
    incomingBody.length > existing.body.length + 40 &&
    !existing.body.includes(incomingBody.slice(0, 40));

  return addsDetail ? { ...existing, body: incomingBody } : existing;
}
