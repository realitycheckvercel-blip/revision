import { getAdapter } from "./ai";
import { PROMPT_VERSION } from "./ai/prompt";
import { reinforce, splitNewFromRepeat } from "./dedupe";
import { INITIAL_HALF_LIFE } from "./memory";
import { getProfile } from "./profiles";
import { addDays, storage, uid } from "./storage/local";
import type { Item, Session, Settings, SummaryResult } from "./types";

export interface IngestResult {
  session: Session;
  result: SummaryResult;
  freshCount: number;
  repeatLabels: string[];
}

/**
 * Turns a day's raw dump into a saved session and items.
 *
 * Shared by the manual Tonight flow and the automatic one, so a day logged
 * without the user touching anything is identical to one they typed by hand.
 */
export async function ingestDay(
  dump: string,
  date: string,
  settings: Settings,
  profileId = settings.profileId,
): Promise<IngestResult> {
  const profile = getProfile(profileId);
  const knownBefore = storage.getItems();

  const result = await getAdapter(settings).summarize({
    rawText: dump,
    profile,
    extraInstruction: profileId === "custom" ? settings.customInstruction : undefined,
    knownLabels: knownBefore.map((i) => i.label),
  });

  const prior = storage.getSessionByDate(date);

  const session: Session = {
    id: prior?.id ?? uid(),
    profileId,
    date,
    createdAt: prior?.createdAt ?? new Date().toISOString(),
    rawText: prior ? `${prior.rawText}\n\n---\n\n${dump}` : dump,
    summary: result.summary,
    stopPoint: result.stopPoint,
    nextActions: result.nextActions,
    promptVersion: PROMPT_VERSION,
    model:
      settings.aiProvider === "gemini"
        ? settings.geminiModel
        : settings.aiProvider === "ollama"
          ? settings.ollamaModel
          : settings.openRouterModel,
  };
  storage.saveSession(session);

  const { fresh, repeats } = splitNewFromRepeat(result.items, knownBefore);

  repeats.forEach(({ existing, incoming }) => {
    const updated = reinforce(existing, incoming.body);
    if (updated !== existing) storage.updateItem(updated);
  });

  const items: Item[] = fresh.map((i) => ({
    id: uid(),
    sessionId: session.id,
    kind: i.kind,
    label: i.label,
    body: i.body,
    question: i.question,
    answer: i.answer,
    halfLifeDays: INITIAL_HALF_LIFE,
    lastReviewedAt: null,
    nextReviewAt: addDays(date, 1),
  }));
  storage.saveItems(items);

  return {
    session,
    result,
    freshCount: items.length,
    repeatLabels: repeats.map((r) => r.existing.label),
  };
}
