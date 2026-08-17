/**
 * Revison Capture — storage layer.
 *
 * The thinking happens in observe.js, which runs on the page and knows what
 * kind of page it is. This worker only decides whether a digest is allowed to
 * be kept, merges it into the day, and answers the popup and the app.
 *
 * Nothing is uploaded. Everything below lives in this browser.
 */

const MIN_SECONDS = 20; // under this it was a glance, not a visit

const DEFAULT_BLOCKLIST = [
  "mail.google.com",
  "web.whatsapp.com",
  "web.telegram.org",
  "messenger.com",
  "accounts.google.com",
  "login.microsoftonline.com",
  "onlinebanking",
  "chase.com",
  "paypal.com",
];

const get = (keys) => chrome.storage.local.get(keys);
const set = (obj) => chrome.storage.local.set(obj);

function localDate(ts = Date.now()) {
  const d = new Date(ts);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

const dayKey = (date) => `day:${date}`;

async function blocked(url, host) {
  const { blocklist } = await get("blocklist");
  const list = blocklist ?? DEFAULT_BLOCKLIST;
  return list.some((b) => b && (host.includes(b) || url.includes(b)));
}

const uniq = (a = [], b = [], cap) => [...new Set([...a, ...b])].slice(0, cap);

/**
 * Sections are keyed by heading, so revisiting a page deepens the existing
 * coverage map rather than replacing it with whatever was on screen last.
 */
function mergeSections(prev = [], next = []) {
  const byHeading = new Map();
  for (const s of [...prev, ...next]) {
    const key = s.heading ?? "";
    const existing = byHeading.get(key);
    if (!existing) {
      byHeading.set(key, { ...s, blocks: [...(s.blocks ?? [])] });
    } else {
      existing.seconds = Math.max(existing.seconds ?? 0, s.seconds ?? 0);
      existing.blocks = uniq(existing.blocks, s.blocks, 3);
    }
  }
  return [...byHeading.values()].sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0)).slice(0, 8);
}

/** Merge a fresh digest over whatever we already had for that page today. */
function merge(prev, next) {
  if (!prev) return next;
  return {
    ...prev,
    ...next,
    // The page reports cumulative active time, so take the larger, never the sum.
    activeSeconds: Math.max(prev.activeSeconds ?? 0, next.activeSeconds ?? 0),
    scrollDepth: Math.max(prev.scrollDepth ?? 0, next.scrollDepth ?? 0),
    selections: uniq(prev.selections, next.selections, 8),
    clicks: uniq(prev.clicks, next.clicks, 14),
    queries: uniq(prev.queries, next.queries, 6),
    sections: mergeSections(prev.sections, next.sections),
    excerpt: next.excerpt || prev.excerpt || "",
    // Keep the longest transcript seen — it grows as they watch further.
    spoken:
      (next.spoken ?? "").length >= (prev.spoken ?? "").length ? next.spoken : prev.spoken,
  };
}

async function storeDigest(digest) {
  const { paused } = await get("paused");
  if (paused) return;
  if (!digest?.url || !/^https?:/.test(digest.url)) return;
  if (await blocked(digest.url, digest.host ?? "")) return;

  const date = localDate();
  const key = dayKey(date);
  const store = (await get(key))[key] ?? {};
  store[digest.url] = merge(store[digest.url], digest);
  await set({ [key]: store });
}

chrome.runtime.onInstalled.addListener(async () => {
  const { blocklist } = await get("blocklist");
  if (!blocklist) await set({ blocklist: DEFAULT_BLOCKLIST });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.type === "DIGEST") {
      await storeDigest(msg.digest);
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "GET_DAY") {
      const date = msg.date ?? localDate();
      const key = dayKey(date);
      const store = (await get(key))[key] ?? {};
      const pages = Object.values(store)
        .filter((p) => (p.activeSeconds ?? 0) >= MIN_SECONDS)
        .sort((a, b) => (b.activeSeconds ?? 0) - (a.activeSeconds ?? 0));
      sendResponse({ ok: true, date, pages });
      return;
    }

    if (msg.type === "GET_STATE") {
      const { paused, blocklist } = await get(["paused", "blocklist"]);
      sendResponse({
        ok: true,
        paused: Boolean(paused),
        blocklist: blocklist ?? DEFAULT_BLOCKLIST,
      });
      return;
    }

    if (msg.type === "SET_PAUSED") {
      await set({ paused: msg.paused });
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "SET_BLOCKLIST") {
      await set({ blocklist: msg.blocklist });
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "CLEAR_DAY") {
      await chrome.storage.local.remove(dayKey(msg.date ?? localDate()));
      sendResponse({ ok: true });
      return;
    }

    sendResponse({ ok: false, error: "unknown message" });
  })();

  return true; // async reply
});
