"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BUCKET_COLOR, bucketOf, isHollow } from "@/lib/srs";
import { storage } from "@/lib/storage/local";
import type { Item, Session } from "@/lib/types";

export default function TimelinePage() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    setSessions(storage.getSessions());
    setItems(storage.getItems());
  }, []);

  const filtered = useMemo(() => {
    if (!sessions) return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return sessions;
    return sessions.filter((s) => {
      const own = items.filter((i) => i.sessionId === s.id);
      return (
        s.summary.toLowerCase().includes(needle) ||
        s.rawText.toLowerCase().includes(needle) ||
        own.some(
          (i) => i.label.toLowerCase().includes(needle) || i.body.toLowerCase().includes(needle),
        )
      );
    });
  }, [sessions, items, q]);

  if (!sessions) return null;

  if (sessions.length === 0) {
    return (
      <>
        <h1>Timeline</h1>
        <p className="sub">No sessions logged yet.</p>
        <div className="card">
          <div className="empty">
            <Link href="/tonight">
              <button className="primary">Log today</button>
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="stagger">
      <div>
        <h1>Timeline</h1>
        <p className="sub">
          {sessions.length} session{sessions.length === 1 ? "" : "s"} · {items.length} items
        </p>
      </div>

      <div className="field">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search everything you have logged…"
        />
      </div>

      {filtered.length === 0 && (
        <div className="card">
          <div className="empty">Nothing matches &ldquo;{q}&rdquo;.</div>
        </div>
      )}

      {filtered.map((s) => {
        const own = items.filter((i) => i.sessionId === s.id);
        return (
          <div className="card" key={s.id}>
            <div className="card-head">
              <h2>
                {new Date(s.date + "T00:00:00").toLocaleDateString(undefined, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                })}
              </h2>
              <span className="mono">
                {s.date} · {own.length} item{own.length === 1 ? "" : "s"}
              </span>
            </div>
            <p style={{ margin: "0 0 14px", color: "var(--ink-muted)", fontSize: 14 }}>
              {s.summary}
            </p>
            {own.map((i) => {
              const isConcept = i.kind === "concept";
              const b = bucketOf(i);
              return (
                <div className="item" key={i.id}>
                  <span
                    className={`dot ${isConcept && isHollow(b) ? "hollow" : ""}`}
                    style={{ background: isConcept ? BUCKET_COLOR[b] : "var(--untested)" }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="item-label">{i.label}</div>
                    <div className="item-body">{i.body}</div>
                  </div>
                  {!isConcept && <span className="tag">{i.kind}</span>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
