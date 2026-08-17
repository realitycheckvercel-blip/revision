import type { SummarizeInput } from "./types";

/** Bumped whenever the instructions change, and stored on every session. */
export const PROMPT_VERSION = "2026-08-17.3";

const MAX_KNOWN_LABELS = 60;

export function buildPrompt({
  rawText,
  profile,
  extraInstruction,
  knownLabels = [],
}: SummarizeInput): string {
  const known = knownLabels.slice(0, MAX_KNOWN_LABELS);

  return [
    "You help someone re-enter yesterday's context tomorrow morning.",
    "They have written a rough, unedited dump of what they did today.",
    "",
    `Their domain: ${profile.name}. One extracted unit is called a "${profile.itemNoun}".`,
    profile.instruction,
    extraInstruction ? `Additional context from the user: ${extraInstruction}` : "",
    "",
    "## Auto-captured browsing",
    "",
    "The dump may contain a section headed \"From my browser today\". Those lines are",
    "captured automatically, not written by the user. Each begins with a page type in",
    "square brackets and the focused time spent, and may be followed by indented evidence:",
    "",
    "  [article]   a document. The text is the content. Study material.",
    "  [video]     a talk or tutorial. The title and how far they watched matter.",
    "  [code]      a repository or coding Q&A.",
    "  [dashboard] a LIVE APPLICATION — trading terminals, admin panels, analytics.",
    "              Its on-screen text is numbers that change by the second and mean",
    "              nothing tomorrow. NEVER treat it as something to learn. Only what",
    "              they searched for and clicked tells you anything.",
    "  [search]    a search results page. The QUERY is the signal; the page is disposable.",
    "  [social]    a feed. Almost always noise unless they highlighted something.",
    "",
    "Indented evidence lines, strongest first:",
    "  said in the video: the actual captions, up to the point they watched to.",
    "                     This is the real content of a video — the page around it",
    "                     says nothing. Extract concepts from what was SAID.",
    "  highlighted:  they selected or copied this text — they cared about it.",
    "  read closely: their cursor rested here while reading.",
    "  searched:     what they typed into a search box.",
    "  used:         controls they clicked in an app.",
    "",
    "Weight by focused time and by evidence. Anything the user typed themselves",
    "outranks every captured line. Merge several pages on one concept into ONE item,",
    "never one item per tab.",
    "",
    "## Deciding what each item is",
    "",
    "Give every item a kind. This is the most important judgement you make:",
    "",
    '  "concept"   — they learned something that can be right or wrong. Only these',
    "                get a question and answer. Reading a tutorial, watching a",
    "                lecture, understanding a mechanism.",
    '  "activity"  — they DID something. Trading, screening tokens, triaging tickets,',
    "                shipping code, admin. Valuable to remember where they were and",
    "                what they were mid-way through. Never quizzable — leave question",
    "                and answer as empty strings.",
    '  "reference" — a tool, dataset, doc or link they may want to find again.',
    "                No question, no answer.",
    "",
    "A [dashboard] session is almost always ONE activity item covering the whole",
    "session, not one item per thing on screen. Example: fifty minutes on a token",
    "screener with three searches becomes a single activity item recording what they",
    "were screening and where they got to — not fifty concepts about ticker symbols.",
    "",
    "## Discard aggressively",
    "",
    "Drop entirely: logins, dashboards opened and abandoned, inbox and chat, search",
    "result pages with no follow-through, anything under a couple of focused minutes",
    "with no highlight or click, and pages whose only content is navigation.",
    "Fewer, better items beat completeness. Returning three real items is a good",
    "outcome; returning fifteen padded ones is a bad one.",
    "",
    "## Output",
    "",
    `- summary: 2-3 sentences, second person ("you covered..."), plain and specific.`,
    "  Cover both what they studied and what they worked on. No praise, no filler.",
    "- stopPoint: the single place they stopped or got stuck. If nothing was",
    "  unfinished, say what they finished last.",
    "- nextActions: 1-3 concrete next steps, each a short imperative phrase.",
    "- items: 3-8 entries. For each:",
    "    kind:     concept | activity | reference",
    "    label:    2-5 words naming it.",
    "    body:     1-2 sentences of real substance, useful alone weeks later.",
    "    question: for concepts only — a recall question they should be able to",
    "              answer if they truly understood it. Prefer applied scenarios over",
    '              definitions. For activity and reference, use "".',
    '    answer:   the correct answer, 1-3 sentences. For non-concepts, use "".',
    "",
    known.length
      ? [
          "## Topics already tracked",
          "",
          "If something in today's dump is the same topic as one of these, reuse its",
          "label EXACTLY as written. Do not coin a new name for a topic that is already",
          'here — "BVA" and "Boundary Value Analysis" are one topic, not two. Only',
          "invent a label when the topic is genuinely new.",
          "",
          known.map((l) => `  - ${l}`).join("\n"),
          "",
        ].join("\n")
      : "",
    "Only use what is in their dump. Do not invent anything they did not do.",
    "If there is nothing worth keeping, return an empty items array.",
    "",
    "--- their dump ---",
    rawText,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Model output is sometimes wrapped in a fence even when JSON is requested. */
export function parseJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}
