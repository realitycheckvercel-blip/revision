import type { ChatMessage, Profile, Settings, SummaryResult } from "../types";

export interface SummarizeInput {
  rawText: string;
  profile: Profile;
  /** Extra domain instruction when the custom profile is selected. */
  extraInstruction?: string;
  /**
   * Labels already being tracked. Shown to the model so it reuses an existing
   * name for a topic it has seen before — semantic matching at no extra cost,
   * where string similarity alone misses "BVA" against "Boundary Value Analysis".
   */
  knownLabels?: string[];
}

/**
 * The only surface the app uses to reach a model. Swapping providers — or
 * moving the call to a server route later — means one more implementation.
 */
export interface AIAdapter {
  summarize(input: SummarizeInput): Promise<SummaryResult>;
  /** Free-form conversation, used by the assistant. */
  chat?(messages: ChatMessage[]): Promise<string>;
  /** Same, but delivering the reply as it is generated. */
  chatStream?(messages: ChatMessage[], onDelta: (text: string) => void): Promise<string>;
}

export type AdapterFactory = (settings: Settings) => AIAdapter;
