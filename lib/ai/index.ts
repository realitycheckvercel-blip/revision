import type { Settings } from "../types";
import { makeGemini } from "./gemini";
import { makeOllama } from "./ollama";
import { makeOpenRouter } from "./openrouter";
import type { AIAdapter } from "./types";

import { storage } from "../storage/local";

/**
 * Always builds from freshly-read settings.
 *
 * Pages hold settings in React state from mount, so a key saved on another tab
 * — or a moment ago on the Settings page — could otherwise be missing here, and
 * the provider reports that as a bare 401 with no clue as to why.
 */
export function getAdapter(settings?: Settings): AIAdapter {
  const s = { ...(settings ?? storage.getSettings()), ...storage.getSettings() };
  if (s.aiProvider === "ollama") return makeOllama(s);
  if (s.aiProvider === "gemini") return makeGemini(s);
  return makeOpenRouter(s);
}

export function hasProvider(s: Settings): boolean {
  if (s.aiProvider === "ollama") return Boolean(s.ollamaHost);
  if (s.aiProvider === "gemini") return Boolean(s.geminiKey);
  return Boolean(s.openRouterKey);
}

export type { AIAdapter } from "./types";
