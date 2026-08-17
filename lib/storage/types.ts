import type { DayRecord } from "../ledger";
import type { ChatMessage, Item, Outcome, Review, Session, Settings } from "../types";

/**
 * The only surface the app uses to reach data.
 *
 * Everything above this interface is storage-agnostic, so adding a Postgres or
 * Supabase backend later means writing one more implementation, not touching
 * any feature code.
 */
export interface StorageAdapter {
  getSettings(): Settings;
  saveSettings(s: Settings): void;

  saveSession(s: Session): void;
  getSessions(): Session[];
  getSessionByDate(date: string): Session | null;

  saveItems(items: Item[]): void;
  getItems(): Item[];
  getDueItems(today: string, limit: number): Item[];
  updateItem(item: Item): void;

  recordReview(itemId: string, outcome: Outcome, predicted?: number): Review;
  getReviews(): Review[];

  getLedger(): Record<string, DayRecord>;
  saveLedger(ledger: Record<string, DayRecord>): void;
  deleteSession(id: string): void;
  deleteItemsForSession(sessionId: string): void;

  getChat(): ChatMessage[];
  saveChat(messages: ChatMessage[]): void;
  clearChat(): void;

  exportAll(): string;
  importAll(json: string): void;
  wipeAll(): void;
}
