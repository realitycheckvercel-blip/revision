import { hasProvider } from "./ai";
import { composeDump, getCaptureState, requestCapture } from "./capture";
import { ingestDay } from "./ingest";
import { pendingDays, recordDay } from "./ledger";
import { detectProfile } from "./profiles";
import type { Settings } from "./types";

/** Not worth an API call, and not worth showing as a day's work. */
const MIN_FOCUSED_SECONDS = 300;

/** One day per open. A backlog fills in over a few visits without a stall. */
const MAX_PER_RUN = 2;

export interface AutoLogResult {
  date: string;
  freshCount: number;
  summary: string;
  detected: string;
}

/**
 * Logs finished days without being asked, and writes down what happened either
 * way.
 *
 * Every day it considers gets a durable verdict — logged, nothing, blocked or
 * failed with a reason. A day it could not process is retried on the next open
 * rather than silently vanishing, which is the difference between a recorder
 * you can rely on and one you merely hope is working.
 *
 * Today is deliberately never touched: it is not over, and a summary written at
 * noon is wrong by the evening.
 */
export async function autoLog(settings: Settings): Promise<AutoLogResult[]> {
  const pending = pendingDays();
  if (pending.length === 0) return [];

  if (!settings.autoLog) {
    pending.forEach((date) =>
      recordDay({ date, state: "blocked", reason: "Automatic write-up is switched off", auto: true }),
    );
    return [];
  }

  if (!hasProvider(settings)) {
    pending.forEach((date) =>
      recordDay({ date, state: "blocked", reason: "No AI provider set up", auto: true }),
    );
    return [];
  }

  // One probe for the extension, rather than failing each day separately.
  try {
    const state = await getCaptureState();
    if (state.paused) {
      pending.forEach((date) =>
        recordDay({ date, state: "blocked", reason: "Capture was paused", auto: true }),
      );
      return [];
    }
  } catch {
    pending.forEach((date) =>
      recordDay({ date, state: "blocked", reason: "Capture extension not installed", auto: true }),
    );
    return [];
  }

  const done: AutoLogResult[] = [];

  for (const date of pending) {
    if (done.length >= MAX_PER_RUN) break;

    let pages;
    try {
      pages = await requestCapture(date);
    } catch (e) {
      recordDay({
        date,
        state: "failed",
        reason: e instanceof Error ? e.message : "Could not read the capture",
        auto: true,
      });
      continue;
    }

    const focused = pages.reduce((n, p) => n + (p.activeSeconds ?? 0), 0);
    if (pages.length === 0 || focused < MIN_FOCUSED_SECONDS) {
      recordDay({
        date,
        state: "nothing",
        reason: pages.length === 0 ? "Nothing was captured" : "Under five focused minutes",
        auto: true,
      });
      continue;
    }

    const profileId = settings.profileId === "auto" ? detectProfile(pages) : settings.profileId;

    try {
      const res = await ingestDay(composeDump(pages, ""), date, settings, profileId);
      recordDay({
        date,
        state: "logged",
        itemCount: res.freshCount,
        auto: true,
      });
      done.push({
        date,
        freshCount: res.freshCount,
        summary: res.result.summary,
        detected: profileId,
      });
    } catch (e) {
      // Recorded as a gap and retried later, never dropped on the floor.
      recordDay({
        date,
        state: "failed",
        reason: e instanceof Error ? e.message : String(e),
        auto: true,
      });
    }
  }

  return done;
}
