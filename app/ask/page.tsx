"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { getAdapter, hasProvider } from "@/lib/ai";
import { openingLine, systemPrompt, toChat } from "@/lib/assistant";
import { storage } from "@/lib/storage/local";
import type { ChatMessage, Settings } from "@/lib/types";

const SUGGESTIONS = [
  "What should I do next?",
  "Quiz me on my weakest topic",
  "Am I on track for the target date?",
  "What kind of companies should I apply to?",
  "Draft an outreach email for me",
];

export default function AskPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [opening, setOpening] = useState("");
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState("");
  const [briefing, setBriefing] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const s = storage.getSettings();
    setSettings(s);
    setOpening(openingLine(s));
    // Conversation survives reloads and days, so it is genuinely continuous.
    const saved = storage.getChat();
    setHistory(saved);

    // Brief on arrival, but only on a fresh thread — re-briefing on top of an
    // existing conversation would just be noise every time they open the tab.
    if (saved.length > 0 || !hasProvider(s) || storage.getSessions().length === 0) return;

    let cancelled = false;
    (async () => {
      setBriefing(true);
      try {
        const adapter = getAdapter(s);
        const payload = toChat(systemPrompt(s), [
          {
            role: "user",
            content:
              "I just opened the app. Brief me in under 60 words: where I left off, the single " +
              "most useful thing to do right now, and anything genuinely urgent about my target " +
              "date. No greeting, no preamble, no bullet list — just say it.",
          },
        ]);

        if (adapter.chatStream) {
          await adapter.chatStream(payload, (d) => {
            if (!cancelled) setBrief((prev) => prev + d);
          });
        } else if (adapter.chat) {
          const reply = await adapter.chat(payload);
          if (!cancelled) setBrief(reply.trim());
        }
      } catch {
        // Silent — the static opening line still carries the numbers.
      } finally {
        if (!cancelled) setBriefing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [history, streaming]);

  const send = useCallback(
    async (text: string) => {
      const s = storage.getSettings();
      if (!text.trim() || busy || !hasProvider(s)) return;

      const next: ChatMessage[] = [...storage.getChat(), { role: "user", content: text.trim() }];
      setHistory(next);
      storage.saveChat(next);
      setInput("");
      setBusy(true);
      setError("");
      setStreaming("");

      try {
        const adapter = getAdapter(s);
        const payload = toChat(systemPrompt(s), next);

        let reply = "";
        if (adapter.chatStream) {
          reply = await adapter.chatStream(payload, (delta) =>
            setStreaming((prev) => prev + delta),
          );
        } else if (adapter.chat) {
          reply = await adapter.chat(payload);
        } else {
          throw new Error("This provider does not support conversation. Use OpenRouter.");
        }

        const done: ChatMessage[] = [...next, { role: "assistant", content: reply.trim() }];
        setHistory(done);
        storage.saveChat(done);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setStreaming("");
        setBusy(false);
      }
    },
    [busy],
  );

  if (!settings) return null;

  const name = settings.assistantName?.trim() || "Friday";
  const ready = hasProvider(settings);

  return (
    <div className="chat-page">
      <div className="chat-head">
        <h1 style={{ marginBottom: 2 }}>{name}</h1>
        <p className="sub" style={{ margin: 0 }}>
          Remembers everything you have logged, and every conversation you have had.
        </p>
      </div>

      {!ready && (
        <div className="notice">
          <strong>No AI provider yet.</strong>{" "}
          <Link href="/settings">Add a free OpenRouter key in Settings</Link>.
        </div>
      )}

      <div className="chat-scroll">
        <div className="msg assistant">{opening}</div>

        {(brief || briefing) && (
          <div className="msg assistant">
            {brief || (
              <span className="muted">
                <span className="spin" />
                reading your state
              </span>
            )}
          </div>
        )}

        {history.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.content}
          </div>
        ))}

        {busy && (
          <div className="msg assistant">
            {streaming || (
              <span className="muted">
                <span className="spin" />
                thinking — free models queue, this can take a moment
              </span>
            )}
          </div>
        )}

        {error && <div className="notice err">{error}</div>}
        <div ref={endRef} />
      </div>

      <div className="chat-foot">
        {history.length === 0 && (
          <div className="chips">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="sm ghost" disabled={!ready || busy} onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}

        <form
          className="row"
          style={{ flexWrap: "nowrap" }}
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            type="text"
            value={input}
            disabled={!ready || busy}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask ${name}…`}
            style={{ flex: 1 }}
          />
          <button className="primary" type="submit" disabled={!ready || busy || !input.trim()}>
            Send
          </button>
        </form>

        {history.length > 0 && (
          <button
            className="ghost sm"
            style={{ marginTop: 10 }}
            onClick={() => {
              if (!confirm("Clear this conversation? Its memory goes with it.")) return;
              storage.clearChat();
              setHistory([]);
            }}
          >
            Clear conversation
          </button>
        )}
      </div>
    </div>
  );
}
