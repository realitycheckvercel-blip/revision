import type { ChatMessage, Settings, SummaryResult } from "../types";
import { normalize } from "./gemini";
import { headerSafeKey, sanitizeKey } from "./keys";
import { buildPrompt, parseJson } from "./prompt";
import type { AIAdapter, SummarizeInput } from "./types";

const BASE = "https://openrouter.ai/api/v1";

/**
 * OpenRouter exposes an OpenAI-compatible endpoint in front of many providers,
 * including a set of genuinely free models. The key is the user's own and is
 * sent straight from their browser — it is never stored in this repo or passed
 * through any server, because there is no server.
 */
export class OpenRouterAdapter implements AIAdapter {
  constructor(
    private key: string,
    private model: string,
  ) {}

  private async call(messages: ChatMessage[], json: boolean): Promise<string> {
    const key = headerSafeKey(this.key, "OpenRouter");

    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      // Only the two headers the request actually needs. Extra custom headers
      // widen the CORS preflight for no benefit, and a rejected preflight looks
      // exactly like a missing Authorization header from the browser side.
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`OpenRouter returned ${res.status}. ${detail.slice(0, 300)}`);
    }

    const data = await res.json();
    const text: string | undefined = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("OpenRouter returned no content. Try another model in Settings.");
    return text;
  }

  async summarize(input: SummarizeInput): Promise<SummaryResult> {
    const text = await this.call(
      [
        {
          role: "system",
          content: "You return only valid JSON matching the requested shape. No prose, no fences.",
        },
        { role: "user", content: buildPrompt(input) },
      ],
      true,
    );
    return normalize(parseJson(text));
  }

  async chat(messages: ChatMessage[]): Promise<string> {
    return this.call(messages, false);
  }

  /**
   * Streams the reply token by token.
   *
   * Free models sit in a queue and can take a minute to finish, which reads as
   * a frozen page. Streaming does not make them faster, but the first words
   * arrive in a second or two, so the wait becomes visible progress instead of
   * a dead spinner.
   */
  async chatStream(messages: ChatMessage[], onDelta: (text: string) => void): Promise<string> {
    const key = headerSafeKey(this.key, "OpenRouter");

    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: this.model, messages, stream: true }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`OpenRouter returned ${res.status}. ${detail.slice(0, 300)}`);
    }
    if (!res.body) throw new Error("OpenRouter returned no stream.");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // SSE frames are separated by a blank line; a frame can span chunks.
      let cut: number;
      while ((cut = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, cut).trim();
        buffer = buffer.slice(cut + 1);

        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return full;

        try {
          const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content;
          if (delta) {
            full += delta;
            onDelta(delta);
          }
        } catch {
          // OpenRouter sends periodic comment/keepalive frames; skip them.
        }
      }
    }

    return full;
  }
}

export interface RouterModel {
  id: string;
  name: string;
  free: boolean;
  context: number;
}

/** Lists models this key can use, free ones first. */
export async function listOpenRouterModels(rawKey: string): Promise<RouterModel[]> {
  const key = sanitizeKey(rawKey);
  const res = await fetch(`${BASE}/models`, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
  if (!res.ok) throw new Error(`Model list failed (${res.status}).`);

  const data = await res.json();

  interface RawModel {
    id: string;
    name?: string;
    context_length?: number;
    pricing?: Record<string, string>;
    architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  }

  return (data.data ?? [])
    .filter((m: RawModel) => {
      const free =
        m.id.endsWith(":free") ||
        (Number(m.pricing?.prompt ?? 1) === 0 && Number(m.pricing?.completion ?? 1) === 0);
      if (!free) return false;
      // The free tier includes media models. Some of them (music generators)
      // declare "text+audio" output and would slip past a plain "outputs text"
      // check, so require text output and no media output.
      const out = m.architecture?.output_modalities;
      const takesText = m.architecture?.input_modalities?.includes("text") ?? true;
      const givesText = out ? out.includes("text") && !out.some((o) => o !== "text") : true;
      return takesText && givesText;
    })
    .map((m: RawModel) => ({
      id: m.id,
      name: m.name ?? m.id,
      context: m.context_length ?? 0,
      free: true,
    }))
    .sort((a: RouterModel, b: RouterModel) => b.context - a.context || a.id.localeCompare(b.id));
}

export function makeOpenRouter(s: Settings): AIAdapter {
  return new OpenRouterAdapter(s.openRouterKey, s.openRouterModel);
}
