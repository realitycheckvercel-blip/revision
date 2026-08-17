import { sanitizeKey } from "../ai/keys";
import { recallProbability } from "../memory";
import type { DayRecord } from "../ledger";
import type { ChatMessage, Item, Outcome, Review, Session, Settings } from "../types";
import type { StorageAdapter } from "./types";

const KEYS = {
  settings: "revison.settings",
  sessions: "revison.sessions",
  items: "revison.items",
  reviews: "revison.reviews",
  chat: "revison.chat",
  ledger: "revison.ledger",
} as const;

/** Conversation turns kept. Enough for real continuity, bounded for prompt size. */
const CHAT_LIMIT = 40;

export const DEFAULT_SETTINGS: Settings = {
  about: "",
  autoLog: true,
  assistantName: "Friday",
  openRouterKey: "",
  // 1M context and free — a day of captured browsing plus a video transcript
  // is a long prompt, so context size matters more than raw capability here.
  openRouterModel: "nvidia/nemotron-3.5-lightning:free",
  targetDate: "",
  targetLabel: "Interview",
  dailyMinutes: 5,
  profileId: "auto",
  customProfileName: "Custom",
  customInstruction: "",
  aiProvider: "openrouter",
  geminiKey: "",
  geminiModel: "gemini-2.0-flash",
  ollamaHost: "http://localhost:11434",
  ollamaModel: "llama3.1",
};

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Local date as YYYY-MM-DD, in the user's own timezone (not UTC). */
export function today(): string {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() + days);
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

/**
 * Everything lives in this browser. Nothing is sent anywhere except the
 * summarize call, which goes straight from the browser to the AI provider.
 */
class LocalAdapter implements StorageAdapter {
  getSettings(): Settings {
    const s = { ...DEFAULT_SETTINGS, ...read<Partial<Settings>>(KEYS.settings, {}) };
    // Heals keys already saved with stray characters from a paste, which would
    // otherwise keep failing at fetch time with an opaque header error.
    return {
      ...s,
      openRouterKey: sanitizeKey(s.openRouterKey),
      geminiKey: sanitizeKey(s.geminiKey),
    };
  }

  saveSettings(s: Settings): void {
    write(KEYS.settings, s);
  }

  saveSession(s: Session): void {
    const all = this.getSessions().filter((x) => x.id !== s.id);
    all.push(s);
    all.sort((a, b) => (a.date < b.date ? 1 : -1));
    write(KEYS.sessions, all);
  }

  getSessions(): Session[] {
    return read<Session[]>(KEYS.sessions, []);
  }

  getSessionByDate(date: string): Session | null {
    return this.getSessions().find((s) => s.date === date) ?? null;
  }

  saveItems(items: Item[]): void {
    const all = this.getItems();
    write(KEYS.items, [...all, ...items]);
  }

  getItems(): Item[] {
    return read<Item[]>(KEYS.items, []).map((raw) => {
      const legacy = raw as Item & { intervalDays?: number };
      return {
        ...raw,
        // Items saved before kinds existed were all study material.
        kind: raw.kind ?? "concept",
        // Before the memory model there was an interval; it is the closest
        // available estimate of a half-life, so carry it across.
        halfLifeDays: raw.halfLifeDays ?? legacy.intervalDays ?? 2,
      };
    });
  }

  getDueItems(day: string, limit: number): Item[] {
    return this.getItems()
      // Only concepts are ever quizzed — activities are context, not questions.
      .filter((i) => i.kind === "concept" && i.nextReviewAt <= day)
      // Most decayed first.
      .sort(
        (a, b) =>
          recallProbability(a, day) - recallProbability(b, day) ||
          (a.nextReviewAt < b.nextReviewAt ? -1 : 1),
      )
      .slice(0, limit);
  }

  updateItem(item: Item): void {
    const all = this.getItems().map((i) => (i.id === item.id ? item : i));
    write(KEYS.items, all);
  }

  recordReview(itemId: string, outcome: Outcome, predicted?: number): Review {
    const review: Review = {
      id: uid(),
      itemId,
      reviewedAt: new Date().toISOString(),
      outcome,
      predicted,
    };
    write(KEYS.reviews, [...this.getReviews(), review]);
    return review;
  }

  getReviews(): Review[] {
    return read<Review[]>(KEYS.reviews, []);
  }

  getChat(): ChatMessage[] {
    return read<ChatMessage[]>(KEYS.chat, []);
  }

  saveChat(messages: ChatMessage[]): void {
    // Keep the tail: recent turns carry the thread, old ones just cost tokens.
    write(KEYS.chat, messages.slice(-CHAT_LIMIT));
  }

  clearChat(): void {
    write(KEYS.chat, []);
  }

  getLedger(): Record<string, DayRecord> {
    return read<Record<string, DayRecord>>(KEYS.ledger, {});
  }

  saveLedger(ledger: Record<string, DayRecord>): void {
    write(KEYS.ledger, ledger);
  }

  deleteSession(id: string): void {
    write(KEYS.sessions, this.getSessions().filter((s) => s.id !== id));
  }

  deleteItemsForSession(sessionId: string): void {
    const keep = this.getItems().filter((i) => i.sessionId !== sessionId);
    const removed = new Set(
      this.getItems().filter((i) => i.sessionId === sessionId).map((i) => i.id),
    );
    write(KEYS.items, keep);
    write(KEYS.reviews, this.getReviews().filter((r) => !removed.has(r.itemId)));
  }

  exportAll(): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        version: 1,
        sessions: this.getSessions(),
        items: this.getItems(),
        reviews: this.getReviews(),
        chat: this.getChat(),
        ledger: this.getLedger(),
      },
      null,
      2,
    );
  }

  importAll(json: string): void {
    const data = JSON.parse(json);
    if (data.sessions) write(KEYS.sessions, data.sessions);
    if (data.items) write(KEYS.items, data.items);
    if (data.reviews) write(KEYS.reviews, data.reviews);
    if (data.chat) write(KEYS.chat, data.chat);
    if (data.ledger) write(KEYS.ledger, data.ledger);
  }

  wipeAll(): void {
    Object.values(KEYS).forEach((k) => window.localStorage.removeItem(k));
  }
}

export const storage: StorageAdapter = new LocalAdapter();
