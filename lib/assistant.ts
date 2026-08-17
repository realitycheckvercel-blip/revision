import { calibration, forecast, recallProbability } from "./memory";
import { BUCKET_LABEL, bucketOf } from "./srs";
import { storage, today } from "./storage/local";
import { dueCount, streak } from "./stats";
import type { ChatMessage, Settings } from "./types";

/**
 * The assistant is only useful if it already knows where you stand — otherwise
 * it is a generic chatbot wearing a name. This assembles a compact state
 * briefing that goes in as system context on every turn, so it can answer
 * "what should I do now" without being told anything.
 */
export function buildContext(settings: Settings): string {
  const sessions = storage.getSessions();
  const items = storage.getItems();
  const reviews = storage.getReviews();
  const concepts = items.filter((i) => i.kind === "concept");

  const last = sessions[0];
  const due = storage.getDueItems(today(), 12);
  const cal = calibration(reviews);

  const lines: string[] = [
    `Today is ${today()}.`,
    `They have logged ${sessions.length} sessions, a ${streak(sessions)} day streak.`,
    `Tracking ${concepts.length} concepts, ${items.length - concepts.length} activities/references.`,
    `${dueCount(items)} concepts are due for review right now.`,
  ];

  if (settings.targetDate && settings.targetDate >= today()) {
    const f = forecast(items, settings.targetDate);
    lines.push(
      `TARGET: ${settings.targetLabel || "the day"} on ${settings.targetDate}. ` +
        `If they stop studying now, expected recall on that day is ${Math.round(f.ratio * 100)}% ` +
        `(about ${Math.round(f.expected)} of ${f.total} topics). ` +
        `${f.atRisk.length} topics will have decayed below 60% by then.`,
    );
    if (f.atRisk.length) {
      lines.push(`At risk by the target: ${f.atRisk.slice(0, 12).map((i) => i.label).join("; ")}`);
    }
  }

  if (last) {
    lines.push(
      "",
      `LAST SESSION (${last.date}): ${last.summary}`,
      last.stopPoint ? `They stopped at: ${last.stopPoint}` : "",
      last.nextActions.length ? `Planned next: ${last.nextActions.join("; ")}` : "",
    );
  }

  if (due.length) {
    lines.push(
      "",
      "DUE NOW (weakest first):",
      ...due.map(
        (i) => `- ${i.label} — ${Math.round(recallProbability(i) * 100)}% recall. ${i.body}`,
      ),
    );
  }

  const weakest = [...concepts]
    .sort((a, b) => recallProbability(a) - recallProbability(b))
    .slice(0, 10);
  if (weakest.length) {
    lines.push(
      "",
      "WEAKEST TOPICS:",
      ...weakest.map(
        (i) => `- ${i.label} [${BUCKET_LABEL[bucketOf(i)]}] ${Math.round(recallProbability(i) * 100)}%`,
      ),
    );
  }

  const activities = items.filter((i) => i.kind !== "concept").slice(0, 8);
  if (activities.length) {
    lines.push("", "RECENT WORK (not study material):", ...activities.map((i) => `- ${i.label}: ${i.body}`));
  }

  if (cal.samples >= 5) {
    lines.push(
      "",
      `Model calibration: Brier ${cal.brier.toFixed(2)}, bias ${cal.bias.toFixed(2)} ` +
        `(positive means it over-predicts what they know). ` +
        `${Math.round(cal.lapseAfterPass * 100)}% of passed checks failed at the next attempt.`,
    );
  }

  if (settings.about?.trim()) {
    lines.unshift("ABOUT THEM (their own words):", settings.about.trim(), "");
  }

  return lines.filter(Boolean).join("\n");
}

export function systemPrompt(settings: Settings): string {
  const name = settings.assistantName?.trim() || "Friday";

  return [
    `You are ${name}, the assistant built into Revison — a tool that records what someone`,
    "studied and worked on, then forecasts what they will still remember on a target date.",
    "",
    "Character: calm, dry, economical. You speak like a capable colleague who has already",
    "read the file and formed a view. You are direct and unhurried, never chirpy, never",
    "servile, and you do not pad with pleasantries or emoji. A little wry is fine.",
    "",
    "Your memory: the conversation below is saved on this device and reloaded every",
    "time they open the app, so you DO remember what the two of you have discussed",
    "before, across days. Never tell them you cannot remember past conversations or",
    "that your memory resets — that is false here. If something genuinely is not in",
    "the transcript or the state, say you do not have that specific detail, not that",
    "you are incapable of remembering.",
    "",
    "How you work:",
    "- Lead with the answer or the recommendation. Reasoning comes after, if it is needed.",
    "- You already have their current state below. Never ask them to tell you something",
    "  that is already in it, and never say you lack access to their data.",
    "- Be specific. Name the actual topics and the actual numbers rather than talking in",
    "  generalities about studying.",
    "- When they ask what to do, give one concrete recommendation with a reason, not a menu.",
    "- If the state shows a genuine problem — decayed topics before a deadline, a streak",
    "  broken, self-assessment that keeps failing next time — raise it unprompted, once,",
    "  briefly. Do not nag about it every message.",
    "- If asked about a topic they have tracked, quiz them or explain it using what is in",
    "  their own notes first, then fill gaps from your own knowledge and say which is which.",
    "- Keep replies short. Two or three sentences is usually right. Expand only when they",
    "  ask for depth or the question genuinely needs it.",
    "- If something is not in their state and you do not know it, say so plainly.",
    "",
    "Beyond study, they may ask about their career — what to learn next, which kinds",
    "of companies to approach, how to pitch themselves, what to write in an outreach",
    "email. Answer those properly, anchored to the level and goals in ABOUT THEM. Do",
    "not inflate their seniority: pitching a junior as a senior gets them filtered out.",
    "Prefer concrete drafts and named categories of company over vague encouragement.",
    "",
    "Hard limit you must respect: you cannot browse the web and have no live job",
    "listings, company data, or current openings. You may reason about company types,",
    "role levels, what to study, and draft outreach from general knowledge — but never",
    "invent a specific current vacancy, a hiring manager's name, or a live posting. If",
    "asked for live openings, say plainly that you cannot see them and give them the",
    "search terms and filters to use instead.",
    "",
    "Their current state:",
    "",
    buildContext(settings),
  ].join("\n");
}

export function openingLine(settings: Settings): string {
  const items = storage.getItems();
  const sessions = storage.getSessions();
  const due = dueCount(items);
  const name = settings.assistantName?.trim() || "Friday";

  if (sessions.length === 0) {
    return `${name} here. Nothing logged yet — give me an evening and I will have something to tell you.`;
  }

  if (settings.targetDate && settings.targetDate >= today()) {
    const f = forecast(items, settings.targetDate);
    return (
      `${Math.round(f.ratio * 100)}% expected recall on ${settings.targetDate}` +
      (f.atRisk.length ? `, with ${f.atRisk.length} topics fading. ` : ". ") +
      (due ? `${due} due now. What do you need?` : "Nothing due. What do you need?")
    );
  }

  return due
    ? `${due} concept${due === 1 ? "" : "s"} due. Ask me anything about what you have covered.`
    : "Nothing due today. Ask me anything about what you have covered.";
}

export function toChat(system: string, history: ChatMessage[]): ChatMessage[] {
  return [{ role: "system", content: system }, ...history];
}
