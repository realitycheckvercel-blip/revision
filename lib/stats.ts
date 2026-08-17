import { addDays, today } from "./storage/local";
import type { Item, Review, Session } from "./types";

/** Consecutive days ending today (or yesterday) that have a logged session. */
export function streak(sessions: Session[]): number {
  if (sessions.length === 0) return 0;
  const days = new Set(sessions.map((s) => s.date));

  const now = today();
  // A streak survives until the current day is over, so start from yesterday
  // if nothing is logged yet today.
  let cursor = days.has(now) ? now : addDays(now, -1);
  if (!days.has(cursor)) return 0;

  let n = 0;
  while (days.has(cursor)) {
    n += 1;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export interface DayCell {
  date: string;
  /** 0-4, drives the sequential ramp. */
  level: number;
  sessions: number;
  reviews: number;
}

/** Last `days` days, oldest first — the activity strip. */
export function activity(sessions: Session[], reviews: Review[], days = 28): DayCell[] {
  const sessionsByDay = new Map<string, number>();
  sessions.forEach((s) => sessionsByDay.set(s.date, (sessionsByDay.get(s.date) ?? 0) + 1));

  const reviewsByDay = new Map<string, number>();
  reviews.forEach((r) => {
    const d = r.reviewedAt.slice(0, 10);
    reviewsByDay.set(d, (reviewsByDay.get(d) ?? 0) + 1);
  });

  const out: DayCell[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today(), -i);
    const s = sessionsByDay.get(date) ?? 0;
    const r = reviewsByDay.get(date) ?? 0;
    const score = s * 2 + r;
    out.push({
      date,
      sessions: s,
      reviews: r,
      level: score === 0 ? 0 : score <= 2 ? 1 : score <= 4 ? 2 : score <= 7 ? 3 : 4,
    });
  }
  return out;
}

export function dueCount(items: Item[]): number {
  const now = today();
  return items.filter((i) => i.kind === "concept" && i.nextReviewAt <= now).length;
}
