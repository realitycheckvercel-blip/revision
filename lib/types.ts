/** "auto" is not a mode — it means infer the mode from what they actually did. */
export type ProfileId = "auto" | "study" | "work" | "research" | "media" | "custom";

export type RecallMode = "quiz" | "resume" | "thread" | "none";

export interface Profile {
  id: ProfileId;
  name: string;
  /** What one extracted unit is called, e.g. "topic" or "task". */
  itemNoun: string;
  recallMode: RecallMode;
  /** Placeholder shown in the evening capture box. */
  placeholder: string;
  /** Domain-specific instruction appended to the summarizer prompt. */
  instruction: string;
}

export interface Session {
  id: string;
  profileId: ProfileId;
  /** Local date, YYYY-MM-DD. */
  date: string;
  createdAt: string;
  rawText: string;
  summary: string;
  stopPoint: string;
  nextActions: string[];
  /** Which prompt and model produced this, so results stay reproducible. */
  promptVersion?: string;
  model?: string;
}

/**
 * Not everything you do is something to be quizzed on.
 *
 * concept   — you learned something. Gets a recall check and a confidence score.
 * activity  — you did something. Worth remembering where you were, not testing.
 * reference — a thing you looked up and may want to find again.
 */
export type ItemKind = "concept" | "activity" | "reference";

export interface Item {
  id: string;
  sessionId: string;
  kind: ItemKind;
  /** Short name of the topic/task/thread. */
  label: string;
  /** One or two sentences of substance, so the item is useful alone. */
  body: string;
  /**
   * Days until recall probability decays to 50%. The single state variable of
   * the memory model — everything else (confidence, due date, forecast) is
   * derived from it rather than tracked separately.
   */
  halfLifeDays: number;
  lastReviewedAt: string | null;
  /** Local date, YYYY-MM-DD. */
  nextReviewAt: string;
  question: string;
  answer: string;
}

export type Outcome = "again" | "hard" | "good";

export interface Review {
  id: string;
  itemId: string;
  reviewedAt: string;
  outcome: Outcome;
  /**
   * Recall probability the model assigned just before you answered. Stored so
   * predictions can be scored against outcomes — without it the scheduler
   * cannot be evaluated, only tinkered with.
   */
  predicted?: number;
}

/** What the AI adapter must return for one captured session. */
export interface SummaryResult {
  summary: string;
  stopPoint: string;
  nextActions: string[];
  items: Array<{
    kind: ItemKind;
    label: string;
    body: string;
    /** Empty for activity and reference items — those are never quizzed. */
    question: string;
    answer: string;
  }>;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Settings {
  /**
   * Who you are and what you are aiming at, in your own words. Everything the
   * assistant says is filtered through this — without it, advice is generic.
   */
  about: string;
  /** Summarise finished days on open, with no button press. On by default. */
  autoLog: boolean;
  /** What the assistant calls itself. */
  assistantName: string;
  openRouterKey: string;
  openRouterModel: string;
  /** The day it has to be in your head — interview, exam, launch. */
  targetDate: string;
  targetLabel: string;
  /** Minutes a day you are willing to spend, used to size the daily queue. */
  dailyMinutes: number;
  profileId: ProfileId;
  customProfileName: string;
  customInstruction: string;
  aiProvider: "openrouter" | "gemini" | "ollama";
  geminiKey: string;
  geminiModel: string;
  ollamaHost: string;
  ollamaModel: string;
}
