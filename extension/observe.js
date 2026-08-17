/**
 * Revison — attention observer.
 *
 * Not a scraper. It works out what KIND of page this is, then keeps only the
 * evidence that suits it. On a live dashboard the on-screen text is numbers
 * that change every second, so none of it is kept — only what you did.
 *
 * On a long article, attention is grouped BY SECTION rather than kept as a flat
 * top-N, so an hour of reading reports coverage across the whole document
 * instead of only wherever the cursor happened to rest longest.
 *
 * Everything stays in this browser.
 */

(() => {
  if (window.top !== window) return; // ignore iframes
  if (!/^https?:/.test(location.href)) return;
  // Never observe Revison itself — otherwise the app's own copy ends up in the
  // capture and the user reviews our placeholder text.
  if (document.querySelector('meta[name="revison-app"]')) return;

  // ---------------------------------------------------------------- config

  const REPORT_EVERY_MS = 15000;
  const IDLE_AFTER_MS = 60000;
  const MOUSE_SAMPLE_MS = 400;
  const MUTATION_WATCH_MS = 6000;
  const HEADING_REFRESH_MS = 10000;

  const MIN_BLOCK_WORDS = 9;
  const MIN_SELECTION_WORDS = 4;
  const MAX_SELECTIONS = 6;
  const MAX_CLICKS = 12;
  const MAX_QUERIES = 5;
  const MAX_SECTIONS = 6;
  const BLOCKS_PER_SECTION = 2;
  const MAX_EXCERPT = 900;

  // ---------------------------------------------------------------- state

  let activeMs = 0;
  let lastTick = Date.now();
  let lastInput = Date.now();
  let mutations = 0;
  let maxScroll = 0;

  const selections = [];
  const clicks = [];
  const queries = [];

  /** sectionKey -> { heading, ms, blocks: Map<text, ms> } */
  const sections = new Map();

  // ---------------------------------------------------------------- privacy

  const SECRETISH = [
    /\b[A-Fa-f0-9]{32,}\b/g,
    /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/g,
    /\b0x[a-fA-F0-9]{40}\b/g,
    /\b[\w.+-]+@[\w-]+\.[\w.]+\b/g,
    /\b(?:\d[ -]*?){13,16}\b/g,
  ];

  const redact = (s) => SECRETISH.reduce((acc, re) => acc.replace(re, "[redacted]"), String(s ?? ""));
  const clean = (s, max = 220) => redact(s).replace(/\s+/g, " ").trim().slice(0, max);
  const wordCount = (s) => (s.trim().match(/\S+/g) ?? []).length;

  function isSensitiveField(el) {
    if (!el) return true;
    const type = (el.type ?? "").toLowerCase();
    if (["password", "email", "tel", "hidden"].includes(type)) return true;
    const auto = (el.getAttribute?.("autocomplete") ?? "").toLowerCase();
    if (auto.includes("cc-") || auto.includes("password") || auto.includes("one-time")) return true;
    const name = ((el.name ?? "") + " " + (el.id ?? "")).toLowerCase();
    return /pass|card|cvv|ssn|secret|token|otp|pin/.test(name);
  }

  // ---------------------------------------------------------------- chrome

  /** Nav, sidebars, related-post rails and footers are not what you read. */
  function isChrome(el) {
    return Boolean(
      el.closest(
        "nav, aside, footer, header, form, [role=navigation], [role=banner], " +
          "[role=complementary], [class*='sidebar'], [class*='related'], [class*='recommend'], " +
          "[class*='nav'], [class*='menu'], [class*='footer'], [class*='promo'], [class*='byline']",
      ),
    );
  }

  /** Looks like a sentence, not a byline or a stack of link labels. */
  function looksLikeProse(text) {
    if (wordCount(text) < MIN_BLOCK_WORDS) return false;
    const letters = (text.match(/[a-zA-Z]/g) ?? []).length;
    if (letters / text.length < 0.55) return false; // mostly digits/symbols
    return /[a-z]\s|[a-z][.,;:]/.test(text); // has lowercase running text
  }

  // ---------------------------------------------------------------- signals

  const onInput = () => (lastInput = Date.now());
  ["mousemove", "keydown", "scroll", "click", "wheel", "touchstart"].forEach((ev) =>
    window.addEventListener(ev, onInput, { passive: true, capture: true }),
  );

  window.addEventListener(
    "scroll",
    () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      if (h > 0) maxScroll = Math.max(maxScroll, Math.min(1, window.scrollY / h));
    },
    { passive: true },
  );

  function addSelection(text) {
    const t = clean(text, 300);
    if (wordCount(t) < MIN_SELECTION_WORDS) return; // drop stray drag fragments
    if (selections.length >= MAX_SELECTIONS) return;
    if (selections.some((s) => s.includes(t) || t.includes(s))) return;
    selections.push(t);
  }

  document.addEventListener(
    "mouseup",
    () => addSelection(window.getSelection()?.toString() ?? ""),
    { passive: true },
  );
  document.addEventListener(
    "copy",
    () => addSelection(window.getSelection()?.toString() ?? ""),
    { passive: true },
  );

  document.addEventListener(
    "click",
    (e) => {
      const el = e.target?.closest?.("a, button, [role=button], [role=tab], summary");
      if (!el || clicks.length >= MAX_CLICKS) return;
      const label = clean(el.innerText || el.getAttribute("aria-label") || "", 60);
      if (label && wordCount(label) <= 8 && !clicks.includes(label)) clicks.push(label);
    },
    { passive: true, capture: true },
  );

  document.addEventListener(
    "change",
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== "INPUT" || isSensitiveField(el)) return;
      const isSearch =
        el.type === "search" ||
        /search|query|q\b|filter/i.test((el.name ?? "") + (el.id ?? "") + (el.placeholder ?? ""));
      if (!isSearch) return;
      const v = clean(el.value, 100);
      if (v.length > 1 && queries.length < MAX_QUERIES && !queries.includes(v)) queries.push(v);
    },
    { passive: true, capture: true },
  );

  // ------------------------------------------------- section map (coverage)

  let headings = [];
  let headingsAt = 0;

  function refreshHeadings() {
    if (Date.now() - headingsAt < HEADING_REFRESH_MS) return;
    headingsAt = Date.now();
    headings = [...document.querySelectorAll("h1, h2, h3")]
      .filter((h) => !isChrome(h) && h.innerText?.trim())
      .map((h) => ({
        top: h.getBoundingClientRect().top + window.scrollY,
        text: clean(h.innerText, 90),
      }))
      .sort((a, b) => a.top - b.top);
  }

  /** The heading a block sits under — its section in the document. */
  function sectionFor(block) {
    refreshHeadings();
    const top = block.getBoundingClientRect().top + window.scrollY;
    let found = null;
    for (const h of headings) {
      if (h.top <= top + 4) found = h;
      else break;
    }
    return found?.text ?? "";
  }

  let lastSample = 0;
  window.addEventListener(
    "mousemove",
    (e) => {
      const now = Date.now();
      if (now - lastSample < MOUSE_SAMPLE_MS) return;
      const delta = Math.min(now - lastSample, 2000); // cap so one long pause can't dominate
      lastSample = now;
      if (document.visibilityState !== "visible") return;

      const el = document.elementFromPoint(e.clientX, e.clientY);
      // Only real prose blocks — never article/section/td, which are containers
      // and swallow bylines, dates and whole sidebars.
      const block = el?.closest?.("p, li, h2, h3, h4, blockquote, pre, dd");
      if (!block || isChrome(block)) return;

      const text = clean(block.innerText ?? "", 240);
      if (!looksLikeProse(text)) return;

      const key = sectionFor(block);
      let sec = sections.get(key);
      if (!sec) {
        sec = { heading: key, ms: 0, blocks: new Map() };
        sections.set(key, sec);
      }
      sec.ms += delta;
      sec.blocks.set(text, (sec.blocks.get(text) ?? 0) + delta);
    },
    { passive: true },
  );

  // ---------------------------------------------------------------- classify

  function proseRatio() {
    const prose = [...document.querySelectorAll("p, li, h1, h2, h3, blockquote")].reduce(
      (n, el) => n + (el.innerText?.length ?? 0),
      0,
    );
    const all = document.body?.innerText?.length ?? 1;
    return Math.min(1, prose / Math.max(all, 1));
  }

  function classify() {
    const host = location.hostname.replace(/^www\./, "");
    const path = location.pathname + location.search;

    if (/youtube\.com|vimeo\.com|udemy\.com|coursera\.org/.test(host) || document.querySelector("video"))
      return "video";
    if (/^\/search|[?&]q=|[?&]query=/.test(path) && !/stackoverflow/.test(host)) return "search";
    if (/github\.com|gitlab\.com|stackoverflow\.com|codepen\.io/.test(host)) return "code";
    if (/(^|\.)(x|twitter)\.com|reddit\.com|instagram\.com|facebook\.com|linkedin\.com|tiktok\.com/.test(host))
      return "social";

    const mutationRate = mutations / (MUTATION_WATCH_MS / 1000);
    const grids = document.querySelectorAll("table, [role=grid], [role=table], canvas").length;
    if (mutationRate > 12 || (grids > 0 && proseRatio() < 0.25)) return "dashboard";

    if (document.querySelector("article") || proseRatio() > 0.45) return "article";
    return "unknown";
  }

  try {
    const mo = new MutationObserver((r) => (mutations += r.length));
    mo.observe(document.body ?? document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    setTimeout(() => mo.disconnect(), MUTATION_WATCH_MS);
  } catch {
    /* some pages block observers */
  }

  // ---------------------------------------------------------------- extract

  /**
   * Coverage across the document: the sections you spent time in, each with the
   * lines you lingered on. Spreading across sections is what stops a long read
   * reporting only the last thing you looked at.
   */
  function coverage() {
    return [...sections.values()]
      .filter((s) => s.ms >= 1500)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, MAX_SECTIONS)
      .map((s) => ({
        heading: s.heading,
        seconds: Math.round(s.ms / 1000),
        blocks: [...s.blocks.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, BLOCKS_PER_SECTION)
          .map(([text]) => text),
      }));
  }

  function excerpt() {
    const parts = [...document.querySelectorAll("article p, main p, p")]
      .filter((p) => !isChrome(p))
      .map((p) => p.innerText?.trim() ?? "")
      .filter((t) => wordCount(t) > 15);
    return clean(parts.slice(0, 6).join(" "), MAX_EXCERPT);
  }

  // ------------------------------------------------------------- transcript

  /**
   * A video's page text says nothing about its content — the content is spoken.
   * YouTube ships caption tracks (auto-generated ones exist for most English
   * videos), and the watch page embeds their URLs, so the actual substance is
   * reachable without an API key.
   *
   * Only the portion up to where you actually watched is kept, so abandoning a
   * video after four minutes does not log the whole hour as studied.
   */
  let transcript = null;
  let transcriptTried = false;

  async function fetchTranscript() {
    if (transcriptTried) return;
    transcriptTried = true;
    if (!/youtube\.com/.test(location.hostname)) return;

    try {
      const html = await fetch(location.href).then((r) => r.text());
      const match = html.match(/"captionTracks":(\[.*?\])/);
      if (!match) return;

      const tracks = JSON.parse(match[1]);
      const track = tracks.find((t) => (t.languageCode ?? "").startsWith("en")) ?? tracks[0];
      if (!track?.baseUrl) return;

      const xml = await fetch(track.baseUrl).then((r) => r.text());
      const doc = new DOMParser().parseFromString(xml, "text/xml");
      const cues = [...doc.querySelectorAll("text")].map((n) => ({
        start: Number(n.getAttribute("start") ?? 0),
        text: (n.textContent ?? "").replace(/\s+/g, " ").trim(),
      }));
      if (cues.length) transcript = cues;
    } catch {
      // No captions, or the page shape changed. Title and progress still work.
    }
  }

  function transcriptUpTo(seconds) {
    if (!transcript) return "";
    const spoken = transcript
      .filter((c) => c.start <= seconds + 5)
      .map((c) => c.text)
      .join(" ");
    // Keep the opening and the most recent stretch: the framing plus where you
    // got to, rather than an arbitrary truncation of the middle.
    const text = clean(spoken, 12000);
    if (text.length <= 3000) return text;
    return `${text.slice(0, 1200)} […] ${text.slice(-1800)}`;
  }

  if (document.querySelector("video") && /youtube\.com/.test(location.hostname)) {
    setTimeout(fetchTranscript, 3000);
  }

  function buildDigest() {
    const archetype = classify();
    const base = {
      url: location.href.split("#")[0],
      title: clean(document.title, 160),
      host: location.hostname.replace(/^www\./, ""),
      archetype,
      activeSeconds: Math.round(activeMs / 1000),
      scrollDepth: Number(maxScroll.toFixed(2)),
      selections: selections.slice(0, MAX_SELECTIONS),
      clicks: clicks.slice(0, MAX_CLICKS),
      queries: queries.slice(0, MAX_QUERIES),
      sections: [],
      excerpt: "",
    };

    if (archetype === "article" || archetype === "unknown" || archetype === "code") {
      base.sections = coverage();
      base.excerpt = base.sections.length ? "" : excerpt();
    } else if (archetype === "video") {
      const v = document.querySelector("video");
      if (v?.duration) {
        const pct = Math.round((v.currentTime / v.duration) * 100);
        base.watched = `${Math.round(v.currentTime / 60)}m of ${Math.round(v.duration / 60)}m (${pct}%)`;
        base.spoken = transcriptUpTo(v.currentTime);
      }
      fetchTranscript();
    }
    // dashboard / search / social contribute interaction signals only.

    return base;
  }

  // ---------------------------------------------------------------- report

  const isActive = () =>
    document.visibilityState === "visible" &&
    document.hasFocus() &&
    Date.now() - lastInput < IDLE_AFTER_MS;

  setInterval(() => {
    const now = Date.now();
    if (isActive()) activeMs += now - lastTick;
    lastTick = now;
  }, 1000);

  function report() {
    if (activeMs < 5000) return;
    try {
      chrome.runtime.sendMessage({ type: "DIGEST", digest: buildDigest() }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      /* extension reloaded mid-page */
    }
  }

  setInterval(report, REPORT_EVERY_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") report();
  });
  window.addEventListener("pagehide", report);
})();
