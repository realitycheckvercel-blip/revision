import type { ChatMessage, ItemKind, Settings, SummaryResult } from "../types";
import { sanitizeKey } from "./keys";
import { buildPrompt, parseJson } from "./prompt";
import type { AIAdapter, SummarizeInput } from "./types";

const BASE = "https://generativelanguage.googleapis.com/v1beta";

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    stopPoint: { type: "STRING" },
    nextActions: { type: "ARRAY", items: { type: "STRING" } },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          kind: { type: "STRING", enum: ["concept", "activity", "reference"] },
          label: { type: "STRING" },
          body: { type: "STRING" },
          question: { type: "STRING" },
          answer: { type: "STRING" },
        },
        required: ["kind", "label", "body", "question", "answer"],
      },
    },
  },
  required: ["summary", "stopPoint", "nextActions", "items"],
};

/**
 * Calls Google directly from the browser with the user's own key.
 * The key never touches a Revison server, because there isn't one.
 */
export class GeminiAdapter implements AIAdapter {
  constructor(
    private key: string,
    private model: string,
  ) {}

  async summarize(input: SummarizeInput): Promise<SummaryResult> {
    if (!this.key) throw new Error("No Gemini API key set. Add one in Settings.");

    const res = await fetch(
      `${BASE}/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: buildPrompt(input) }] }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Gemini returned ${res.status}. ${detail.slice(0, 300)}`);
    }

    const data = await res.json();
    const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini returned no content. Try a different model in Settings.");

    return normalize(parseJson(text));
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    if (!this.key) throw new Error("No Gemini API key set. Add one in Settings.");

    // Gemini keeps the system instruction out of the turn list.
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const turns = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    const res = await fetch(
      `${BASE}/models/${encodeURIComponent(this.model)}:generateContent?key=${encodeURIComponent(this.key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: turns,
          ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        }),
      },
    );

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Gemini returned ${res.status}. ${detail.slice(0, 300)}`);
    }

    const data = await res.json();
    const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini returned no content.");
    return text;
  }
}

/** Lists the models this key can actually use, so a retired name isn't a dead end. */
export async function listGeminiModels(rawKey: string): Promise<string[]> {
  const key = sanitizeKey(rawKey);
  const res = await fetch(`${BASE}/models?key=${encodeURIComponent(key)}&pageSize=100`);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Key check failed (${res.status}). ${detail.slice(0, 200)}`);
  }
  const data = await res.json();
  return (data.models ?? [])
    .filter((m: { supportedGenerationMethods?: string[] }) =>
      m.supportedGenerationMethods?.includes("generateContent"),
    )
    .map((m: { name: string }) => m.name.replace(/^models\//, ""))
    .sort();
}

export function normalize(raw: unknown): SummaryResult {
  const o = (raw ?? {}) as Record<string, unknown>;
  const items = Array.isArray(o.items) ? o.items : [];
  return {
    summary: String(o.summary ?? "").trim(),
    stopPoint: String(o.stopPoint ?? "").trim(),
    nextActions: (Array.isArray(o.nextActions) ? o.nextActions : []).map(String),
    items: items
      .map((i) => {
        const it = (i ?? {}) as Record<string, unknown>;
        const raw = String(it.kind ?? "concept").toLowerCase();
        const kind: ItemKind =
          raw === "activity" || raw === "reference" ? raw : "concept";
        const question = String(it.question ?? "").trim();
        const answer = String(it.answer ?? "").trim();
        return {
          // A concept with no question can't be reviewed, so it isn't one.
          kind: kind === "concept" && (!question || !answer) ? "reference" : kind,
          label: String(it.label ?? "").trim(),
          body: String(it.body ?? "").trim(),
          question,
          answer,
        };
      })
      .filter((i) => i.label),
  };
}

export function makeGemini(s: Settings): AIAdapter {
  return new GeminiAdapter(sanitizeKey(s.geminiKey), s.geminiModel);
}
