export type Archetype =
  | "article"
  | "video"
  | "dashboard"
  | "code"
  | "search"
  | "social"
  | "unknown";

export interface CoveredSection {
  heading: string;
  seconds: number;
  /** The lines within that section you lingered on. */
  blocks: string[];
}

export interface CapturedPage {
  url: string;
  title: string;
  host: string;
  archetype: Archetype;
  activeSeconds: number;
  scrollDepth: number;
  /** Text you highlighted or copied — the strongest signal of intent. */
  selections: string[];
  clicks: string[];
  queries: string[];
  /** Where in the document your attention actually went, section by section. */
  sections: CoveredSection[];
  excerpt: string;
  watched?: string;
  /** Captions up to where you actually watched — what a video is really about. */
  spoken?: string;
}

export interface CaptureState {
  paused: boolean;
  blocklist: string[];
}

const MAX_PAGES = 14;
const REPLY_TIMEOUT_MS = 2500;

export const NO_EXTENSION = "NO_EXTENSION";

export function formatMinutes(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
}

export const ARCHETYPE_LABEL: Record<Archetype, string> = {
  article: "reading",
  video: "watching",
  dashboard: "live app",
  code: "code",
  search: "searching",
  social: "feed",
  unknown: "page",
};

function ask<T>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error(NO_EXTENSION));

    const id = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error(NO_EXTENSION));
    }, REPLY_TIMEOUT_MS);

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      const msg = event.data;
      if (!msg || msg.source !== "revison-extension" || msg.id !== id) return;

      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      if (!msg.ok) return reject(new Error(msg.error || "Extension request failed."));
      resolve(msg.data as T);
    }

    window.addEventListener("message", onMessage);
    window.postMessage({ source: "revison-page", id, type, ...payload }, window.location.origin);
  });
}

export function requestCapture(date?: string): Promise<CapturedPage[]> {
  return ask<{ pages: CapturedPage[] }>("GET_DAY", { date }).then((d) => d.pages ?? []);
}

export const getCaptureState = () => ask<CaptureState>("GET_STATE");
export const setPaused = (paused: boolean) => ask("SET_PAUSED", { paused });
export const setBlocklist = (blocklist: string[]) => ask("SET_BLOCKLIST", { blocklist });
export const clearToday = () => ask("CLEAR_DAY");

/**
 * Renders the capture as an editable draft.
 *
 * Each page is tagged with what kind of page it was, because that is what tells
 * the model whether the page is study material or just where you were working.
 * A dashboard contributes only what you did on it — never its text.
 */
/**
 * Renders the capture block only — the caller appends the user's own notes, so
 * regenerating the capture can never duplicate or clobber what they typed.
 */
export function draftFromPages(pages: CapturedPage[]): string {
  if (pages.length === 0) return "";

  const lines: string[] = [];

  for (const p of pages.slice(0, MAX_PAGES)) {
    const bits = [`[${p.archetype}]`, formatMinutes(p.activeSeconds), "·", p.title, `(${p.host})`];
    if (p.archetype === "article" && p.scrollDepth >= 0.15) {
      bits.push(`· read ${Math.round(p.scrollDepth * 100)}%`);
    }
    if (p.watched) bits.push(`· ${p.watched}`);
    lines.push("- " + bits.join(" "));

    if (p.queries?.length) lines.push(`    searched: ${p.queries.join(", ")}`);
    if (p.selections?.length) {
      p.selections.slice(0, 3).forEach((s) => lines.push(`    highlighted: "${s}"`));
    }

    // Section coverage, so a long read reports the whole document rather than
    // only the paragraph the cursor happened to rest on longest.
    for (const sec of p.sections ?? []) {
      const head = sec.heading ? `covered "${sec.heading}"` : "covered";
      lines.push(`    ${head} (${formatMinutes(sec.seconds)})`);
      sec.blocks.slice(0, 2).forEach((b) => lines.push(`      · ${b}`));
    }

    if (p.spoken) lines.push(`    said in the video: ${p.spoken}`);

    if (!p.selections?.length && !p.sections?.length && !p.spoken && p.excerpt) {
      lines.push(`    ${p.excerpt.slice(0, 300)}`);
    }
    if (p.clicks?.length && (p.archetype === "dashboard" || p.archetype === "code")) {
      lines.push(`    used: ${p.clicks.slice(0, 8).join(", ")}`);
    }
  }

  const skipped = pages.length - Math.min(pages.length, MAX_PAGES);
  if (skipped > 0) lines.push(`- (and ${skipped} shorter visits)`);

  return ["From my browser today (focused time only, idle excluded):", ...lines].join("\n");
}

/** Capture block plus whatever the user typed — the text the model receives. */
export function composeDump(pages: CapturedPage[], notes: string): string {
  const capture = draftFromPages(pages);
  const own = notes.trim();
  if (!capture) return own;
  return own ? `${capture}\n\nMy own notes:\n${own}` : capture;
}
