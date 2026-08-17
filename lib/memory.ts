import { addDays, today } from "./storage/local";
import type { Item, Outcome, Review } from "./types";

/**
 * Memory model.
 *
 * The previous scheme moved a "confidence" number by arbitrary steps, which
 * could not answer the question the product exists to answer: what will you
 * still know on the day that matters?
 *
 * This replaces it with an exponential decay model, the standard formulation
 * used in the spaced-repetition literature:
 *
 *     p(recall after Δ days) = 2 ^ (−Δ / h)
 *
 * where h is the item's half-life — the number of days until you are 50% likely
 * to recall it. Every review updates h. Because p is a probability with a date
 * attached, the same model gives us scheduling, the confidence map, and a
 * forecast at an arbitrary future date, instead of three unrelated heuristics.
 */

/** New items start here: p ≈ 0.71 after one day, so the first check is tomorrow. */
export const INITIAL_HALF_LIFE = 2.0;

/** Review an item when its recall probability decays to this. */
export const TARGET_RETENTION = 0.7;

const MIN_HALF_LIFE = 0.4;
const MAX_HALF_LIFE = 365;

function daysBetween(from: string, to: string): number {
  const a = new Date(from + "T00:00:00").getTime();
  const b = new Date(to + "T00:00:00").getTime();
  return Math.max(0, (b - a) / 86_400_000);
}

/** Probability you would recall this item on the given date. */
export function recallProbability(item: Item, onDate: string = today()): number {
  if (!item.lastReviewedAt) return 0; // never tested — no evidence either way
  const h = item.halfLifeDays > 0 ? item.halfLifeDays : INITIAL_HALF_LIFE;
  const elapsed = daysBetween(item.lastReviewedAt, onDate);
  return Math.min(1, Math.max(0, Math.pow(2, -elapsed / h)));
}

/**
 * New half-life after a review.
 *
 * The size of the boost depends on how likely you were to recall it. Getting
 * something right that you were about to forget is far stronger evidence of
 * durable memory than getting right something you saw yesterday — the
 * "desirable difficulty" effect. A naive scheduler ignores this and keeps
 * over-drilling easy items.
 */
export function nextHalfLife(current: number, outcome: Outcome, pAtReview: number): number {
  const h = current > 0 ? current : INITIAL_HALF_LIFE;
  let next: number;

  if (outcome === "good") {
    const gain = 0.4 + 1.2 * (1 - pAtReview);
    next = h * (1 + gain);
  } else if (outcome === "hard") {
    next = h * (1 + 0.25 * (1 - pAtReview));
  } else {
    // A lapse means the previous estimate was wrong, so cut hard.
    next = h * 0.35;
  }

  return Math.min(MAX_HALF_LIFE, Math.max(MIN_HALF_LIFE, next));
}

/** Date at which this item decays to the target retention. */
export function dueDate(lastReviewedAt: string, halfLifeDays: number): string {
  const days = halfLifeDays * -Math.log2(TARGET_RETENTION);
  return addDays(lastReviewedAt, Math.max(1, Math.round(days)));
}

export function applyReview(item: Item, outcome: Outcome): { item: Item; predicted: number } {
  const now = today();
  const predicted = recallProbability(item, now);
  const halfLifeDays = nextHalfLife(item.halfLifeDays, outcome, predicted);

  return {
    predicted,
    item: {
      ...item,
      halfLifeDays,
      lastReviewedAt: now,
      nextReviewAt: dueDate(now, halfLifeDays),
    },
  };
}

// ---------------------------------------------------------------- forecasting

export interface Forecast {
  date: string;
  /** Expected number of items recalled, i.e. the sum of probabilities. */
  expected: number;
  total: number;
  /** Share of items expected to be recalled. */
  ratio: number;
  /** Items that will have decayed below the risk line by then. */
  atRisk: Item[];
}

const RISK_LINE = 0.6;

/**
 * What you will know on a given date if you do nothing more.
 *
 * Summing probabilities is the expected count — the right aggregate for
 * independent Bernoulli outcomes, and far more honest than counting how many
 * items currently sit in a "solid" bucket.
 */
export function forecast(items: Item[], onDate: string): Forecast {
  const concepts = items.filter((i) => i.kind === "concept");
  let expected = 0;
  const atRisk: Item[] = [];

  for (const item of concepts) {
    const p = recallProbability(item, onDate);
    expected += p;
    if (p < RISK_LINE) atRisk.push(item);
  }

  atRisk.sort((a, b) => recallProbability(a, onDate) - recallProbability(b, onDate));

  return {
    date: onDate,
    expected,
    total: concepts.length,
    ratio: concepts.length === 0 ? 0 : expected / concepts.length,
    atRisk,
  };
}

/** Forecast curve from today to the target date, for plotting. */
export function forecastCurve(items: Item[], targetDate: string, points = 14): Forecast[] {
  const span = Math.max(1, Math.round(daysBetween(today(), targetDate)));
  const step = Math.max(1, Math.round(span / points));
  const out: Forecast[] = [];
  for (let d = 0; d <= span; d += step) out.push(forecast(items, addDays(today(), d)));
  return out;
}

// ---------------------------------------------------------------- calibration

export interface Calibration {
  /** Mean squared error between predicted recall and what happened. Lower is better. */
  brier: number;
  /** Positive means the model expects more than you deliver. */
  bias: number;
  samples: number;
  /** Of checks you passed, the share failed at the very next attempt. */
  lapseAfterPass: number;
}

/**
 * Grading our own predictions.
 *
 * Every review stores the probability the model assigned beforehand, so the
 * outcome is a free labelled sample. Without this the scheduler is unfalsifiable
 * — you can change the constants forever and never know if it got better.
 */
export function calibration(reviews: Review[]): Calibration {
  const scored = reviews.filter((r) => typeof r.predicted === "number");

  let sq = 0;
  let bias = 0;
  for (const r of scored) {
    const actual = r.outcome === "good" ? 1 : r.outcome === "hard" ? 0.5 : 0;
    sq += (r.predicted! - actual) ** 2;
    bias += r.predicted! - actual;
  }

  // Order per item, then look for pass immediately followed by failure.
  const byItem = new Map<string, Review[]>();
  for (const r of reviews) {
    const list = byItem.get(r.itemId) ?? [];
    list.push(r);
    byItem.set(r.itemId, list);
  }

  let passes = 0;
  let lapses = 0;
  byItem.forEach((list) => {
    const ordered = [...list].sort((a, b) => (a.reviewedAt < b.reviewedAt ? -1 : 1));
    for (let i = 0; i < ordered.length - 1; i++) {
      if (ordered[i].outcome !== "good") continue;
      passes += 1;
      if (ordered[i + 1].outcome === "again") lapses += 1;
    }
  });

  return {
    brier: scored.length ? sq / scored.length : 0,
    bias: scored.length ? bias / scored.length : 0,
    samples: scored.length,
    lapseAfterPass: passes ? lapses / passes : 0,
  };
}
