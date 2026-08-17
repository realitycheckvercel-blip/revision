"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  BUCKET_COLOR,
  BUCKET_HINT,
  BUCKET_LABEL,
  BUCKET_ORDER,
  type Bucket,
  bucketOf,
  formatProbability,
  isHollow,
} from "@/lib/srs";
import { calibration, forecast, forecastCurve, recallProbability } from "@/lib/memory";
import { storage, today } from "@/lib/storage/local";
import type { Item, Review, Settings } from "@/lib/types";

export default function KnowledgePage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [filter, setFilter] = useState<Bucket | "all">("all");

  useEffect(() => {
    // Only concepts have a recall probability — an activity is context, not knowledge.
    setItems(storage.getItems().filter((i) => i.kind === "concept"));
    setReviews(storage.getReviews());
    setSettings(storage.getSettings());
  }, []);

  if (!items) return null;

  if (items.length === 0) {
    return (
      <>
        <h1>What you know</h1>
        <p className="sub">Nothing tracked yet.</p>
        <div className="card">
          <div className="empty">
            <p style={{ marginTop: 0, maxWidth: 400, marginInline: "auto" }}>
              This fills in as you log evenings and answer morning checks. It is the answer to
              &ldquo;how much do I actually know?&rdquo; — the thing a notes app can never tell you.
            </p>
            <Link href="/tonight">
              <button className="primary">Log today</button>
            </Link>
          </div>
        </div>
      </>
    );
  }

  const counts = BUCKET_ORDER.map((b) => ({
    bucket: b,
    n: items.filter((i) => bucketOf(i) === b).length,
  }));
  const total = items.length;
  const max = Math.max(...counts.map((c) => c.n), 1);
  const tested = items.filter((i) => i.lastReviewedAt !== null).length;

  const hasTarget = Boolean(settings?.targetDate && settings.targetDate >= today());
  const target = hasTarget ? forecast(items, settings!.targetDate) : null;
  const curve = hasTarget ? forecastCurve(items, settings!.targetDate) : [];
  const cal = calibration(reviews);

  const shown = (filter === "all" ? items : items.filter((i) => bucketOf(i) === filter))
    .slice()
    .sort((a, b) => {
      const au = a.lastReviewedAt === null ? 1 : 0;
      const bu = b.lastReviewedAt === null ? 1 : 0;
      return au - bu || recallProbability(a) - recallProbability(b);
    });

  return (
    <div className="stagger">
      <div>
        <h1>What you know</h1>
        <p className="sub">
          {total} tracked · {tested} checked at least once
        </p>
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Confidence</h2>
          <span className="mono">{Math.round((tested / total) * 100)}% checked</span>
        </div>

        {/* Stacked distribution — proportion at a glance. */}
        <div className="stack">
          {counts
            .filter((c) => c.n > 0)
            .map(({ bucket, n }) => (
              <div
                key={bucket}
                className={isHollow(bucket) ? "bar-fill hollow" : undefined}
                style={{
                  flex: n,
                  background: isHollow(bucket) ? undefined : BUCKET_COLOR[bucket],
                  animation: "none",
                }}
                title={`${BUCKET_LABEL[bucket]}: ${n} of ${total}`}
              />
            ))}
        </div>

        <div className="legend">
          {counts.map(({ bucket, n }) => (
            <div className="legend-item" key={bucket}>
              <span
                className={`swatch ${isHollow(bucket) ? "hollow" : ""}`}
                style={{ background: BUCKET_COLOR[bucket] }}
              />
              {BUCKET_LABEL[bucket]} <span className="legend-n">{n}</span>
            </div>
          ))}
        </div>
      </div>

      {target && (
        <div className="card">
          <div className="card-head">
            <h2>
              {settings?.targetLabel || "Target"} · {settings?.targetDate}
            </h2>
            <span className="mono">if you stop studying now</span>
          </div>

          <div className="row" style={{ alignItems: "baseline", gap: 10, marginBottom: 4 }}>
            <span
              className="tile-n"
              style={{ color: target.ratio < 0.7 ? "var(--weak)" : "var(--solid)" }}
            >
              {formatProbability(target.ratio)}
            </span>
            <span className="muted">
              expected recall — about {Math.round(target.expected)} of {target.total} topics
            </span>
          </div>

          {/* Decay curve from today to the target date. */}
          <div
            style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 62, marginTop: 16 }}
          >
            {curve.map((f, i) => (
              <div
                key={i}
                title={`${f.date} — ${formatProbability(f.ratio)}`}
                style={{
                  flex: 1,
                  height: `${Math.max(3, f.ratio * 100)}%`,
                  background: f.ratio < 0.7 ? "var(--weak)" : "var(--solid)",
                  borderRadius: "3px 3px 0 0",
                  opacity: 0.35 + 0.65 * (i / Math.max(1, curve.length - 1)),
                }}
              />
            ))}
          </div>
          <div className="row spread" style={{ marginTop: 7 }}>
            <span className="mono">today</span>
            <span className="mono">{settings?.targetDate}</span>
          </div>

          {target.atRisk.length > 0 && (
            <>
              <div className="eyebrow" style={{ marginTop: 20 }}>
                Will have faded by then — revise these
              </div>
              {target.atRisk.slice(0, 8).map((i) => (
                <div className="item" key={i.id}>
                  <span className="dot" style={{ background: "var(--weak)" }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="item-label">{i.label}</div>
                  </div>
                  <span className="tag">
                    {formatProbability(recallProbability(i, settings!.targetDate))} on the day
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {cal.samples >= 5 && (
        <div className="card">
          <div className="card-head">
            <h2>Is the model right about you?</h2>
            <span className="mono">{cal.samples} checks scored</span>
          </div>
          <p className="faint" style={{ marginTop: 0 }}>
            Every check stores what the model predicted beforehand, so its predictions can be graded
            against what actually happened rather than assumed correct.
          </p>
          <div className="bar-row">
            <span className="muted">Brier</span>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${Math.min(100, cal.brier * 300)}%`,
                  background: cal.brier < 0.15 ? "var(--solid)" : "var(--weak)",
                }}
              />
            </div>
            <span className="count">{cal.brier.toFixed(2)}</span>
          </div>
          <p className="faint" style={{ margin: "2px 0 14px" }}>
            0 is perfect, 0.25 is a coin flip. {cal.brier < 0.15 ? "Well calibrated." : "Still noisy."}
          </p>

          <div className="row spread">
            <span className="muted">
              {cal.bias > 0.05
                ? "Predicts you know more than you do"
                : cal.bias < -0.05
                  ? "Predicts you know less than you do"
                  : "No systematic bias"}
            </span>
            <span className="mono">{cal.bias >= 0 ? "+" : ""}{cal.bias.toFixed(2)}</span>
          </div>

          {cal.lapseAfterPass > 0 && (
            <div className="row spread" style={{ marginTop: 8 }}>
              <span className="muted">Passed once, then failed next time</span>
              <span className="mono">{formatProbability(cal.lapseAfterPass)}</span>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="eyebrow">Breakdown</div>
        {counts.map(({ bucket, n }) => (
          <div key={bucket}>
            <div className="bar-row">
              <span className="muted">{BUCKET_LABEL[bucket]}</span>
              <div className="bar-track">
                <div
                  className={`bar-fill ${isHollow(bucket) ? "hollow" : ""}`}
                  style={{
                    width: `${(n / max) * 100}%`,
                    background: isHollow(bucket) ? undefined : BUCKET_COLOR[bucket],
                  }}
                  title={`${BUCKET_LABEL[bucket]}: ${n}`}
                />
              </div>
              <span className="count">{n}</span>
            </div>
            <div
              className="faint"
              style={{ margin: "-4px 0 12px 101px", fontSize: 12 }}
            >
              {BUCKET_HINT[bucket]}
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-head">
          <h2>{filter === "all" ? "Weakest first" : BUCKET_LABEL[filter]}</h2>
          <div className="row" style={{ gap: 5 }}>
            <button
              className={`sm ${filter === "all" ? "primary" : "ghost"}`}
              onClick={() => setFilter("all")}
            >
              All
            </button>
            {BUCKET_ORDER.map((b) => (
              <button
                key={b}
                className={`sm ${filter === b ? "primary" : "ghost"}`}
                onClick={() => setFilter(b)}
              >
                {BUCKET_LABEL[b]}
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="empty">Nothing in this group.</div>
        ) : (
          shown.slice(0, 40).map((i) => {
            const b = bucketOf(i);
            return (
              <div className="item" key={i.id}>
                <span
                  className={`dot ${isHollow(b) ? "hollow" : ""}`}
                  style={{ background: BUCKET_COLOR[b] }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="item-label">{i.label}</div>
                  <div className="item-body">{i.body}</div>
                </div>
                <span className="tag">
                  {i.lastReviewedAt ? `next ${i.nextReviewAt}` : "never checked"}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
