import type { Settings, SummaryResult } from "../types";
import { normalize } from "./gemini";
import { buildPrompt, parseJson } from "./prompt";
import type { AIAdapter, SummarizeInput } from "./types";

/**
 * Fully offline path. Ollama refuses cross-origin browser requests unless it is
 * started with OLLAMA_ORIGINS set — Settings shows the exact command.
 */
export class OllamaAdapter implements AIAdapter {
  constructor(
    private host: string,
    private model: string,
  ) {}

  async summarize(input: SummarizeInput): Promise<SummaryResult> {
    const res = await fetch(`${this.host.replace(/\/$/, "")}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        prompt: buildPrompt(input),
        format: "json",
        stream: false,
      }),
    }).catch(() => {
      throw new Error(
        `Could not reach Ollama at ${this.host}. Is it running, and started with OLLAMA_ORIGINS set?`,
      );
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Ollama returned ${res.status}. ${detail.slice(0, 300)}`);
    }

    const data = await res.json();
    if (!data.response) throw new Error("Ollama returned no content.");
    return normalize(parseJson(data.response));
  }
}

export function makeOllama(s: Settings): AIAdapter {
  return new OllamaAdapter(s.ollamaHost, s.ollamaModel);
}
