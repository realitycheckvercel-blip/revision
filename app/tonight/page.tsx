"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getAdapter, hasProvider } from "@/lib/ai";
import {
  ARCHETYPE_LABEL,
  type CapturedPage,
  composeDump,
  formatMinutes,
  requestCapture,
} from "@/lib/capture";
import { PROMPT_VERSION } from "@/lib/ai/prompt";
import { reinforce, splitNewFromRepeat } from "@/lib/dedupe";
import { INITIAL_HALF_LIFE } from "@/lib/memory";
import { getProfile } from "@/lib/profiles";
import { addDays, storage, today, uid } from "@/lib/storage/local";
import type { Item, Session, Settings, SummaryResult } from "@/lib/types";

interface Saved {
  result: SummaryResult;
  freshCount: number;
  repeatLabels: string[];
}

const KIND_TITLE = {
  concept: "Learned",
  activity: "Worked on",
  reference: "Looked up",
} as const;

const KIND_NOTE = {
  concept: "first check tomorrow",
  activity: "context, never quizzed",
  reference: "kept, never quizzed",
} as const;

export default function TonightPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [existing, setExisting] = useState<Session | null>(null);

  const [pages, setPages] = useState<CapturedPage[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [pulling, setPulling] = useState(false);
  const [noExtension, setNoExtension] = useState(false);

  // Capture is loaded automatically and lives in its own list, never mixed into
  // the notes box — so refreshing it can't duplicate or overwrite what you typed.
  const loadCapture = useCallback(async () => {
    setPulling(true);
    try {
      setPages(await requestCapture());
      setNoExtension(false);
    } catch {
      setNoExtension(true);
    } finally {
      setPulling(false);
    }
  }, []);

  useEffect(() => {
    setSettings(storage.getSettings());
    setExisting(storage.getSessionByDate(today()));
    loadCapture();
  }, [loadCapture]);

  if (!settings) return null;

  const profile = getProfile(settings.profileId);
  const displayName =
    settings.profileId === "custom" ? settings.customProfileName || "Custom" : profile.name;
  // Was hard-coded to gemini/ollama and silently treated OpenRouter as "ready"
  // because the default Ollama host is always set. Use the shared check.
  const ready = hasProvider(settings);

  const included = pages.filter((p) => !excluded.has(p.url));
  const dump = composeDump(included, notes);
  const canSubmit = dump.trim().length >= 20 && ready && !busy;

  function toggle(url: string) {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }

  async function summarize() {
    if (!settings) return;
    setBusy(true);
    setError("");
    try {
      const knownBefore = storage.getItems();
      const result = await getAdapter(settings).summarize({
        rawText: dump,
        profile,
        extraInstruction: settings.profileId === "custom" ? settings.customInstruction : undefined,
        knownLabels: knownBefore.map((i) => i.label),
      });

      const day = today();
      const prior = storage.getSessionByDate(day);

      const session: Session = {
        id: prior?.id ?? uid(),
        profileId: settings.profileId,
        date: day,
        createdAt: prior?.createdAt ?? new Date().toISOString(),
        rawText: prior ? `${prior.rawText}\n\n---\n\n${dump}` : dump,
        summary: result.summary,
        stopPoint: result.stopPoint,
        nextActions: result.nextActions,
        promptVersion: PROMPT_VERSION,
        model:
          settings.aiProvider === "gemini"
            ? settings.geminiModel
            : settings.aiProvider === "ollama"
              ? settings.ollamaModel
              : settings.openRouterModel,
      };
      storage.saveSession(session);

      // The model reuses known labels, so this now catches only the cases it
      // missed — a cheap safety net rather than the primary mechanism.
      const { fresh, repeats } = splitNewFromRepeat(result.items, knownBefore);

      repeats.forEach(({ existing: prev, incoming }) => {
        const updated = reinforce(prev, incoming.body);
        if (updated !== prev) storage.updateItem(updated);
      });

      const items: Item[] = fresh.map((i) => ({
        id: uid(),
        sessionId: session.id,
        kind: i.kind,
        label: i.label,
        body: i.body,
        question: i.question,
        answer: i.answer,
        halfLifeDays: INITIAL_HALF_LIFE,
        lastReviewedAt: null,
        nextReviewAt: addDays(day, 1),
      }));
      storage.saveItems(items);

      setSaved({
        result,
        freshCount: items.length,
        repeatLabels: repeats.map((r) => r.existing.label),
      });
      setExisting(session);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    const { result, freshCount, repeatLabels } = saved;
    return (
      <div className="stagger">
        <div>
          <h1>Logged</h1>
          <p className="sub">
            {freshCount} new · {repeatLabels.length} already tracked
          </p>
        </div>

        <div className="card">
          <p className="lede" style={{ marginBottom: 20 }}>
            {result.summary}
          </p>

          {result.stopPoint && (
            <div style={{ marginBottom: 18 }}>
              <div className="eyebrow">Stopped at</div>
              <div>{result.stopPoint}</div>
            </div>
          )}

          {result.nextActions.length > 0 && (
            <div>
              <div className="eyebrow">Next</div>
              <ul style={{ margin: 0, paddingLeft: 18, color: "var(--ink-muted)" }}>
                {result.nextActions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {freshCount > 0 &&
          (["concept", "activity", "reference"] as const).map((kind) => {
            const group = result.items.filter(
              (i) => i.kind === kind && !repeatLabels.includes(i.label),
            );
            if (group.length === 0) return null;
            return (
              <div className="card" key={kind}>
                <div className="card-head">
                  <h2>{KIND_TITLE[kind]}</h2>
                  <span className="mono">{KIND_NOTE[kind]}</span>
                </div>
                {group.map((i, n) => (
                  <div className="item" key={n}>
                    <span
                      className={`dot ${kind === "concept" ? "hollow" : ""}`}
                      style={{ background: kind === "concept" ? undefined : "var(--untested)" }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="item-label">{i.label}</div>
                      <div className="item-body">{i.body}</div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}

        {repeatLabels.length > 0 && (
          <div className="card">
            <div className="card-head">
              <h2>Seen before</h2>
              <span className="mono">schedule untouched</span>
            </div>
            <p className="faint" style={{ marginTop: 0 }}>
              These already exist, so they were not duplicated. Their review timing follows how you
              answer, not how often they show up.
            </p>
            <div className="row" style={{ gap: 6 }}>
              {repeatLabels.map((l, n) => (
                <span className="tag" key={n}>
                  {l}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="row">
          <Link href="/">
            <button className="primary">Done</button>
          </Link>
          <button
            onClick={() => {
              setSaved(null);
              setNotes("");
              setExcluded(new Set());
              loadCapture();
            }}
          >
            Add more
          </button>
        </div>
      </div>
    );
  }

  const totalSeconds = included.reduce((n, p) => n + p.activeSeconds, 0);

  return (
    <div className="stagger">
      <div>
        <h1>Tonight</h1>
        <p className="sub">
          {new Date().toLocaleDateString(undefined, {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}{" "}
          · {displayName} ·{" "}
          <Link href="/settings" style={{ borderBottom: "1px solid var(--line-strong)" }}>
            change
          </Link>
        </p>
      </div>

      {!ready && (
        <div className="notice">
          <strong>No AI provider yet.</strong>{" "}
          <Link href="/settings">Add a free key in Settings</Link> — about a minute, no card.
        </div>
      )}

      {error && <div className="notice err">{error}</div>}

      {existing && (
        <div className="notice">
          Already logged today. Anything you add merges into the same day rather than starting a
          second entry.
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>What your browser saw</h2>
          <button className="sm" onClick={loadCapture} disabled={pulling}>
            {pulling && <span className="spin" />}
            {pulling ? "Reading" : "Refresh"}
          </button>
        </div>

        {noExtension ? (
          <div className="faint">
            Capture extension not detected — everything has to be typed by hand. Load it once from
            the <code>extension</code> folder; steps are in Settings → Capture.
          </div>
        ) : pages.length === 0 ? (
          <div className="faint">
            Nothing recorded yet today. Quick glances and idle time are ignored on purpose.
          </div>
        ) : (
          <>
            <p className="faint" style={{ marginTop: 0 }}>
              Click any line to leave it out. {included.length} of {pages.length} included ·{" "}
              {formatMinutes(totalSeconds)} focused.
            </p>
            {pages.map((p) => {
              const off = excluded.has(p.url);
              const evidence = [
                p.selections.length ? `${p.selections.length} highlighted` : "",
                p.sections?.length ? `${p.sections.length} sections` : "",
                p.queries.length ? `${p.queries.length} searched` : "",
                p.clicks.length ? `${p.clicks.length} clicks` : "",
              ].filter(Boolean);

              return (
                <div
                  className="item"
                  key={p.url}
                  onClick={() => toggle(p.url)}
                  style={{ cursor: "pointer", opacity: off ? 0.38 : 1 }}
                >
                  <span
                    className="mono"
                    style={{ minWidth: 42, color: off ? "var(--ink-faint)" : "var(--solid)" }}
                  >
                    {formatMinutes(p.activeSeconds)}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      className="item-label"
                      style={{
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        textDecoration: off ? "line-through" : "none",
                      }}
                    >
                      {p.title}
                    </div>
                    <div className="faint">
                      {ARCHETYPE_LABEL[p.archetype] ?? "page"} · {p.host}
                      {evidence.length ? ` · ${evidence.join(", ")}` : ""}
                    </div>
                  </div>
                  <span className="tag">{off ? "skipped" : "included"}</span>
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="card">
        <label htmlFor="notes">Anything the browser could not see</label>
        <textarea
          id="notes"
          style={{ minHeight: 140 }}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={profile.placeholder}
        />
        <p className="faint" style={{ marginTop: 10 }}>
          Meetings, a book, thinking on a walk. Write it rough — bad grammar is fine, that is what
          the model is for.
        </p>
      </div>

      <details className="card" style={{ marginBottom: 16 }}>
        <summary className="mono" style={{ cursor: "pointer" }}>
          See exactly what gets sent ({dump.length} chars)
        </summary>
        <pre
          style={{
            whiteSpace: "pre-wrap",
            fontSize: 12,
            color: "var(--ink-muted)",
            marginBottom: 0,
            marginTop: 14,
            fontFamily: "var(--mono)",
          }}
        >
          {dump || "Nothing yet."}
        </pre>
      </details>

      <div className="row spread">
        <span className="mono">
          {included.length} pages · {notes.trim().length} chars typed
        </span>
        <button className="primary" disabled={!canSubmit} onClick={summarize}>
          {busy && <span className="spin" />}
          {busy ? "Summarizing" : "Save & summarize"}
        </button>
      </div>
    </div>
  );
}
