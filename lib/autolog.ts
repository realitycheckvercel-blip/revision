import { hasProvider } from "./ai";
import { composeDump, requestCapture } from "./capture";
import { ingestDay } from "./ingest";
import { detectProfile } from "./profiles";
import { addDays, storage, today } from "./storage/local";
import type { Settings } from "./types";

/** Not worth an API call, and not worth showing as a day's work. */
const MIN_FOCUSED_SECONDS = 300;

export interface AutoLogResult {
  date: string;
  freshCount: number;
  summary: string;
  detected: string;
}

/**
 * Logs finished days without being asked.
 *
 * The extension already watched the day; making the user open a page, review a
 * list and press a button to hand that same data over is a tax they pay for the
 * app's benefit, not their own. So this runs on open: any past day that has
 * capture but no session gets summarised silently, and the user only ever sees
 * the result.
 *
 * Today is deliberately skipped — it is not over yet, and summarising a day in
 * progress produces a summary that is wrong by the evening.
 */
export async function autoLog(settings: Settings): Promise<AutoLogResult[]> {
  if (!hasProvider(settings) || settings.autoLog === false) return [];

  const done: AutoLogResult[] = [];

  // Look back a few days so a weekend away still gets picked up.
  for (let back = 1; back <= 3; back++) {
    const date = addDays(today(), -back);
    if (storage.getSessionByDate(date)) continue;

    let pages;
    try {
      pages = await requestCapture(date);
    } catch {
      return done; // no extension — nothing to do automatically
    }

    const focused = pages.reduce((n, p) => n + (p.activeSeconds ?? 0), 0);
    if (pages.length === 0 || focused < MIN_FOCUSED_SECONDS) continue;

    const profileId = settings.profileId === "auto" ? detectProfile(pages) : settings.profileId;

    try {
      const res = await ingestDay(composeDump(pages, ""), date, settings, profileId);
      done.push({
        date,
        freshCount: res.freshCount,
        summary: res.result.summary,
        detected: profileId,
      });
    } catch {
      // Leave the day unlogged rather than saving a broken session; the manual
      // Tonight flow is still there as a fallback.
    }
  }

  return done;
}
