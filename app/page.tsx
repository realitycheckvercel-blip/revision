"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { type AutoLogResult, autoLog } from "@/lib/autolog";
import { type Coverage, coverage, revertDay } from "@/lib/ledger";
import { applyReview, forecast, recallProbability } from "@/lib/memory";
import { BUCKET_COLOR, bucketOf, formatProbability } from "@/lib/srs";
import { activity, dueCount, streak } from "@/lib/stats";
import { storage, today } from "@/lib/storage/local";
import type { Item, Outcome, Review, Session, Settings } from "@/lib/types";

const PROBES_PER_DAY = 3;

export default function MorningPage() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [queue, setQueue] = useState<Item[]>([]);
  const [at, setAt] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoLogged, setAutoLogged] = useState<AutoLogResult[]>([]);
  const [cov, setCov] = useState<Coverage | null>(null);

  function load() {
    const s = storage.getSessions();
    setSessions(s);
    setSession(s[0] ?? null);
    setItems(storage.getItems());
    setReviews(storage.getReviews());
    setSettings(storage.getSettings());
    setQueue(storage.getDueItems(today(), PROBES_PER_DAY));
    setCov(coverage());
  }

  useEffect(() => {
    load();
    setReady(true);

    // Any finished day the extension captured but that was never written up
    // gets summarised right here, without the user asking. Opening the app is
    // the only action they should have to take.
    let cancelled = false;
    (async () => {
      const s = storage.getSettings();
      if (!s.autoLog) return;
      setAutoBusy(true);
      try {
        const logged = await autoLog(s);
        if (cancelled || logged.length === 0) return;
        setAutoLogged(logged);
        load();
      } finally {
        if (!cancelled) setAutoBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rate = useCallback(
    (outcome: Outcome) => {
      setQueue((q) => {
        const item = q[at];
        if (!item) return q;
        const { item: updated, predicted } = applyReview(item, outcome);
        storage.updateItem(updated);
        // The prediction is stored alongside the outcome so the scheduler can
        // be scored later instead of merely tuned.
        storage.recordReview(item.id, outcome, predicted);
        setRevealed(false);
        if (at + 1 >= q.length) setDone(true);
        else setAt(at + 1);
        return q;
      });
    },
    [at],
  );

  // Keyboard-first: space reveals, 1/2/3 rate. Makes the daily loop ~10 seconds.
  useEffect(() => {
    if (!ready || done || queue.length === 0) return;

    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;

      if (!revealed && (e.code === "Space" || e.code === "Enter")) {
        e.preventDefault();
        setRevealed(true);
        return;
      }
      if (revealed) {
        if (e.key === "1") rate("good");
        if (e.key === "2") rate("hard");
        if (e.key === "3") rate("again");
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, done, revealed, queue.length, rate]);

  if (!ready) return null;

  if (!session) {
    return (
      <>
        <h1>Nothing to load yet</h1>
        <p className="sub">Revison needs one evening before it has a morning to give you.</p>
        <div className="card">
          <div className="empty">
            <p style={{ marginTop: 0, maxWidth: 380, marginInline: "auto" }}>
              Log what you did today. Tomorrow this page opens with your brief, where you stopped,
              and the first checks on what you covered.
            </p>
            <Link href="/tonight">
              <button className="primary">Log today</button>
            </Link>
          </div>
        </div>
      </>
    );
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const isToday = session.date === today();
  const current = queue[at];
  const cells = activity(sessions, reviews);
  const concepts = items.filter((i) => i.kind === "concept");
  const solidCount = concepts.filter((i) => bucketOf(i) === "solid").length;
  // What you will still know on the day that matters, if you stop studying now.
  const target =
    settings?.targetDate && settings.targetDate >= today()
      ? forecast(items, settings.targetDate)
      : null;

  return (
    <div className="stagger">
      <div className="span">
        <h1>{greeting}</h1>
        <p className="sub">
          {new Date().toLocaleDateString(undefined, {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </p>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="tile-n">{streak(sessions)}</div>
          <div className="tile-l">Day streak</div>
        </div>
        <div className="tile">
          <div className="tile-n">{dueCount(items)}</div>
          <div className="tile-l">Due today</div>
        </div>
        {target ? (
          <div className="tile">
            <div className="tile-n" style={{ color: target.ratio < 0.7 ? "var(--weak)" : undefined }}>
              {formatProbability(target.ratio)}
            </div>
            <div className="tile-l">On {settings?.targetLabel || "the day"}</div>
          </div>
        ) : (
          <div className="tile">
            <div className="tile-n">
              {solidCount}
              <span style={{ color: "var(--ink-faint)", fontSize: 17 }}>/{concepts.length}</span>
            </div>
            <div className="tile-l">Solid</div>
          </div>
        )}
      </div>

      {autoBusy && (
        <div className="notice">
          <span className="spin" />
          Writing up what you did — you did not have to ask.
        </div>
      )}

      {autoLogged.map((l) => (
        <div className="notice ok" key={l.date}>
          <strong>Logged {l.date} for you.</strong> {l.freshCount} new
          {l.freshCount === 1 ? " item" : " items"}. {l.summary}{" "}
          <button
            className="sm ghost"
            style={{ marginLeft: 6 }}
            onClick={() => {
              if (!confirm(`Remove the write-up for ${l.date} and everything it created?`)) return;
              revertDay(l.date);
              setAutoLogged((prev) => prev.filter((x) => x.date !== l.date));
              load();
            }}
          >
            Not right — remove it
          </button>
        </div>
      ))}

      {cov && (cov.missing.length > 0 || cov.unseen.length > 0) && (
        <div className="card span">
          <div className="card-head">
            <h2>Days it could not record</h2>
            <span className="mono">
              {cov.logged} logged · {cov.quiet} quiet · last {cov.window} days
            </span>
          </div>
          <p className="faint" style={{ marginTop: 0 }}>
            Written down rather than skipped quietly, so you always know what it has and what it
            does not. Anything retryable is tried again next time you open this.
          </p>
          {cov.missing.slice(0, 6).map((m) => (
            <div className="item" key={m.date}>
              <span className="dot" style={{ background: "var(--weak)" }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="item-label">{m.date}</div>
                <div className="item-body">{m.reason ?? "Unknown problem"}</div>
              </div>
              <span className="tag">
                {m.attempts} {m.attempts === 1 ? "try" : "tries"}
              </span>
            </div>
          ))}
          {cov.unseen.length > 0 && (
            <div className="item">
              <span className="dot hollow" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="item-label">
                  {cov.unseen.length} day{cov.unseen.length === 1 ? "" : "s"} never looked at
                </div>
                <div className="item-body">
                  Older than the extension&rsquo;s record, or the app was not opened in time.
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {target && target.atRisk.length > 0 && (
        <div className="notice">
          <strong>
            {target.atRisk.length} topic{target.atRisk.length === 1 ? "" : "s"} will have faded by{" "}
            {settings?.targetDate}.
          </strong>{" "}
          Expected recall on the day is {formatProbability(target.ratio)} if you stop now.{" "}
          <Link href="/knowledge" style={{ borderBottom: "1px solid var(--line-strong)" }}>
            See which
          </Link>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>{isToday ? "Today so far" : "Where you left off"}</h2>
          <span className="mono">{session.date}</span>
        </div>

        <p className="lede">{session.summary}</p>

        {session.stopPoint && (
          <div style={{ marginBottom: 18 }}>
            <div className="eyebrow">Stopped at</div>
            <div>{session.stopPoint}</div>
          </div>
        )}

        {session.nextActions.length > 0 && (
          <div>
            <div className="eyebrow">Pick up with</div>
            <ul style={{ margin: 0, paddingLeft: 18, color: "var(--ink-muted)" }}>
              {session.nextActions.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {queue.length === 0 ? (
        <div className="card">
          <div className="empty">
            Nothing due today. Checks appear the day after you log something, then spread out as you
            get them right.
          </div>
        </div>
      ) : done ? (
        <div className="card">
          <div className="empty">
            <p style={{ marginTop: 0 }}>
              {queue.length} check{queue.length === 1 ? "" : "s"} done. Map updated.
            </p>
            <Link href="/knowledge">
              <button>See what you know</button>
            </Link>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="card-head">
            <h2>Quick checks</h2>
            <div className="pips">
              {queue.map((_, i) => (
                <div key={i} className={`pip ${i <= at ? "on" : ""}`} />
              ))}
            </div>
          </div>

          <div className="row" style={{ gap: 8 }}>
            <span
              className="dot"
              style={{ marginTop: 0, background: BUCKET_COLOR[bucketOf(current)] }}
            />
            <span className="mono">{current.label}</span>
            <span className="mono" style={{ marginLeft: "auto" }}>
              model says {formatProbability(recallProbability(current))}
            </span>
          </div>

          <div className="probe-q">{current.question}</div>

          {revealed ? (
            <>
              <div className="probe-a">{current.answer}</div>
              <div className="eyebrow">How did that go?</div>
              <div className="row">
                <button onClick={() => rate("good")}>
                  Knew it <span className="kbd">1</span>
                </button>
                <button onClick={() => rate("hard")}>
                  Shaky <span className="kbd">2</span>
                </button>
                <button onClick={() => rate("again")}>
                  No idea <span className="kbd">3</span>
                </button>
              </div>
            </>
          ) : (
            <button className="primary" onClick={() => setRevealed(true)}>
              Show answer <span className="kbd" style={{ opacity: 0.7 }}>space</span>
            </button>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <h2>Last 28 days</h2>
          <span className="mono">sessions + checks</span>
        </div>
        <div className="strip">
          {cells.map((c) => (
            <div
              key={c.date}
              className={`cell l${c.level}`}
              title={`${c.date} — ${c.sessions} session${c.sessions === 1 ? "" : "s"}, ${c.reviews} check${c.reviews === 1 ? "" : "s"}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
