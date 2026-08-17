/**
 * API keys arrive by copy-paste, which routinely drags along characters that
 * cannot go in an HTTP header: zero-width spaces, non-breaking spaces, smart
 * quotes, a trailing newline. `fetch` then fails with
 *
 *   "String contains non ISO-8859-1 code point"
 *
 * which says nothing about the real cause. Strip them at the edge instead, and
 * fail with a message that names the problem.
 */

/** Keep only printable ASCII — the character set a header value may contain. */
export function sanitizeKey(raw: string): string {
  return (raw ?? "").replace(/[^\x21-\x7E]/g, "");
}

/** True when the string would be rejected by fetch as a header value. */
export function hasUnsafeChars(raw: string): boolean {
  return sanitizeKey(raw) !== (raw ?? "").trim();
}

export function headerSafeKey(raw: string, provider: string): string {
  const key = sanitizeKey(raw);
  if (!key) {
    throw new Error(
      `No ${provider} key reached the request (received ${raw?.length ?? 0} characters, ` +
        `0 usable). Open Settings and paste the key again.`,
    );
  }
  if (provider === "OpenRouter" && !key.startsWith("sk-or-")) {
    throw new Error(
      `That does not look like an OpenRouter key — it should start with "sk-or-". ` +
        `Got ${key.length} characters starting "${key.slice(0, 6)}".`,
    );
  }
  return key;
}
