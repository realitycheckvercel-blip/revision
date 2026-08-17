import { addDays, storage, today } from "./storage/local";

/**
 * The ingestion ledger.
 *
 * Without this the system is optimistic: a day the extension missed, or that
 * the model failed on, simply has no session — indistinguishable from a day
 * with nothing on it. The user finds out weeks later that there are holes, and
 * a recorder you cannot trust to tell you when it failed is not worth relying
 * on at all.
 *
 * So every day the system considers gets an explicit, durable verdict, and
 * anything unresolved is retried rather than forgotten.
 */

export type DayState =
  | "logged" // written up successfully
  | "nothing" // considered, genuinely nothing worth recording
  | "failed" // attempted and errored — retryable
  | "blocked" // could not attempt (no extension, paused, no key) — retryable
  | "skipped"; // deliberately excluded by the user

export interface DayRecord {
  date: string;
  state: DayState;
  reason?: string;
  attempts: number;
  lastAttemptAt: string;
  itemCount?: number;
  auto: boolean;
}

/** How far back to keep trying. Covers a holiday without retrying forever. */
export const LOOKBACK_DAYS = 14;

/** Stop hammering a day that keeps failing; it stays visible as a gap. */
export const MAX_ATTEMPTS = 4;

export function getLedger(): Record<string, DayRecord> {
  return storage.getLedger();
}

export function recordDay(entry: Omit<DayRecord, "attempts" | "lastAttemptAt">): DayRecord {
  const ledger = getLedger();
  const prev = ledger[entry.date];
  const next: DayRecord = {
    ...entry,
    attempts: (prev?.attempts ?? 0) + 1,
    lastAttemptAt: new Date().toISOString(),
  };
  ledger[entry.date] = next;
  storage.saveLedger(ledger);
  return next;
}

/** Days still worth attempting, oldest first so history fills in order. */
export function pendingDays(): string[] {
  const ledger = getLedger();
  const out: string[] = [];

  for (let back = LOOKBACK_DAYS; back >= 1; back--) {
    const date = addDays(today(), -back);
    if (storage.getSessionByDate(date)) continue;

    const rec = ledger[date];
    if (!rec) {
      out.push(date);
      continue;
    }
    // Resolved verdicts are final; unresolved ones get another go.
    if (rec.state === "nothing" || rec.state === "skipped" || rec.state === "logged") continue;
    if (rec.attempts >= MAX_ATTEMPTS) continue;
    out.push(date);
  }

  return out;
}

export interface Coverage {
  /** Days in the window that hold a written-up session. */
  logged: number;
  /** Days the system looked at and found nothing worth keeping. */
  quiet: number;
  /** Days it wanted to record but could not — the ones that break trust. */
  missing: DayRecord[];
  /** Days never even considered, because the app was not opened. */
  unseen: string[];
  window: number;
}

export function coverage(): Coverage {
  const ledger = getLedger();
  let logged = 0;
  let quiet = 0;
  const missing: DayRecord[] = [];
  const unseen: string[] = [];

  for (let back = LOOKBACK_DAYS; back >= 1; back--) {
    const date = addDays(today(), -back);

    if (storage.getSessionByDate(date)) {
      logged += 1;
      continue;
    }
    const rec = ledger[date];
    if (!rec) {
      unseen.push(date);
    } else if (rec.state === "nothing" || rec.state === "skipped") {
      quiet += 1;
    } else {
      missing.push(rec);
    }
  }

  return { logged, quiet, missing, unseen, window: LOOKBACK_DAYS };
}

/**
 * Undo an automatic write-up. Removes the session and everything it created,
 * and marks the day so it is not immediately logged again — the user's
 * judgement overrides the system's.
 */
export function revertDay(date: string): void {
  const session = storage.getSessionByDate(date);
  if (!session) return;

  storage.deleteItemsForSession(session.id);
  storage.deleteSession(session.id);

  recordDay({
    date,
    state: "skipped",
    reason: "You removed this day",
    auto: false,
  });
}
