"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listGeminiModels } from "@/lib/ai/gemini";
import { hasUnsafeChars, sanitizeKey } from "@/lib/ai/keys";
import { listOpenRouterModels, type RouterModel } from "@/lib/ai/openrouter";
import {
  ARCHETYPE_LABEL,
  type CapturedPage,
  clearToday,
  formatMinutes,
  getCaptureState,
  requestCapture,
  setBlocklist as pushBlocklist,
  setPaused as pushPaused,
} from "@/lib/capture";
import { PROFILE_LIST } from "@/lib/profiles";
import { DEFAULT_SETTINGS, storage } from "@/lib/storage/local";
import type { ProfileId, Settings } from "@/lib/types";

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [testOk, setTestOk] = useState(false);
  const [routerModels, setRouterModels] = useState<RouterModel[]>([]);
  const [routerBusy, setRouterBusy] = useState(false);
  const [routerMsg, setRouterMsg] = useState("");
  const [routerOk, setRouterOk] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // capture
  const [extLoaded, setExtLoaded] = useState(false);
  const [extOn, setExtOn] = useState(false);
  const [paused, setPausedState] = useState(false);
  const [blocklist, setBlocklistState] = useState("");
  const [pages, setPages] = useState<CapturedPage[]>([]);

  const loadCapture = useCallback(async () => {
    try {
      const state = await getCaptureState();
      setExtOn(true);
      setPausedState(state.paused);
      setBlocklistState((state.blocklist ?? []).join("\n"));
      setPages(await requestCapture());
    } catch {
      setExtOn(false);
    } finally {
      setExtLoaded(true);
    }
  }, []);

  useEffect(() => {
    setS(storage.getSettings());
    loadCapture();
  }, [loadCapture]);

  if (!s) return null;

  function update(patch: Partial<Settings>) {
    const next = { ...s!, ...patch };
    setS(next);
    storage.saveSettings(next);
    setSaved(true);
    setTimeout(() => setSaved(false), 1400);
  }

  async function testKey() {
    setTesting(true);
    setTestMsg("");
    try {
      const list = await listGeminiModels(s!.geminiKey);
      setModels(list);
      setTestOk(true);
      setTestMsg(`Key works — ${list.length} models available.`);
    } catch (e) {
      setTestOk(false);
      setModels([]);
      setTestMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setTesting(false);
    }
  }

  async function loadRouterModels() {
    setRouterBusy(true);
    setRouterMsg("");
    try {
      const list = await listOpenRouterModels(s!.openRouterKey);
      setRouterModels(list);
      setRouterOk(true);
      setRouterMsg(`Key works — ${list.length} free models available.`);
      if (list.length && !list.some((m) => m.id === s!.openRouterModel)) {
        update({ openRouterModel: list[0].id });
      }
    } catch (e) {
      setRouterOk(false);
      setRouterModels([]);
      setRouterMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setRouterBusy(false);
    }
  }

  async function togglePause() {
    const next = !paused;
    setPausedState(next);
    try {
      await pushPaused(next);
    } catch {
      setPausedState(!next);
    }
  }

  function download() {
    const blob = new Blob([storage.exportAll()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `revison-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function importFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        storage.importAll(String(reader.result));
        alert("Imported. Reloading.");
        location.reload();
      } catch {
        alert("That file could not be read as a Revison export.");
      }
    };
    reader.readAsText(file);
  }

  function wipe() {
    if (!confirm("Delete every session, item and review stored in this browser? This cannot be undone.")) return;
    if (!confirm("Really delete everything? Export first if you want a copy.")) return;
    storage.wipeAll();
    location.reload();
  }

  const totalSeconds = pages.reduce((n, p) => n + p.activeSeconds, 0);

  return (
    <div className="stagger">
      <div>
        <h1>Settings</h1>
        <p className="sub">
          Everything lives in this browser.{" "}
          {saved && <span style={{ color: "var(--solid)" }}>Saved.</span>}
        </p>
      </div>

      {/* ---------- capture ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>Capture</h2>
          <span className="mono">
            {!extLoaded ? "checking" : extOn ? (paused ? "paused" : "recording") : "not detected"}
          </span>
        </div>

        {extLoaded && !extOn ? (
          <>
            <p className="faint" style={{ marginTop: 0 }}>
              Without the extension, Revison can only see what you type. Loading it takes a minute
              and costs nothing — no store account needed.
            </p>
            <ol style={{ color: "var(--ink-muted)", fontSize: 14, paddingLeft: 20, margin: "0 0 14px" }}>
              <li>
                Open <code>chrome://extensions</code> (or <code>edge://extensions</code>)
              </li>
              <li>
                Turn on <strong>Developer mode</strong>, top right
              </li>
              <li>
                Click <strong>Load unpacked</strong> and pick the <code>extension</code> folder
              </li>
              <li>Reload this page</li>
            </ol>
            <button onClick={loadCapture}>Check again</button>
          </>
        ) : extOn ? (
          <>
            <div className="row spread" style={{ marginBottom: 18 }}>
              <div>
                <div style={{ fontSize: 14 }}>{paused ? "Recording paused" : "Recording"}</div>
                <div className="faint">
                  {paused
                    ? "Nothing is being written down."
                    : "Pages you spend over 15 seconds on, in this browser only."}
                </div>
              </div>
              <button
                className={`switch ${paused ? "" : "on"}`}
                onClick={togglePause}
                aria-label={paused ? "Resume recording" : "Pause recording"}
              />
            </div>

            <div className="eyebrow">
              Today · {pages.length} pages · {formatMinutes(totalSeconds)}
            </div>

            {pages.length === 0 ? (
              <div className="faint" style={{ marginBottom: 16 }}>
                Nothing yet. Browse for a bit, then come back.
              </div>
            ) : (
              <div style={{ maxHeight: 240, overflowY: "auto", marginBottom: 16 }}>
                {pages.slice(0, 20).map((p) => (
                  <div className="item" key={p.url}>
                    <span className="mono" style={{ minWidth: 44, color: "var(--solid)" }}>
                      {formatMinutes(p.activeSeconds)}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        className="item-label"
                        style={{
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {p.title}
                      </div>
                      <div className="faint">
                        {ARCHETYPE_LABEL[p.archetype] ?? "page"} · {p.host}
                        {p.selections?.length ? ` · ${p.selections.length} highlighted` : ""}
                        {p.queries?.length ? ` · ${p.queries.length} searched` : ""}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="field">
              <label>Never record these</label>
              <textarea
                style={{ minHeight: 92, fontFamily: "var(--mono)", fontSize: 12.5 }}
                value={blocklist}
                spellCheck={false}
                onChange={(e) => setBlocklistState(e.target.value)}
              />
              <p className="faint" style={{ marginTop: 7 }}>
                One per line, matched anywhere in the address — <code>bank</code> blocks every site
                containing it.
              </p>
            </div>

            <div className="row">
              <button
                onClick={async () => {
                  await pushBlocklist(
                    blocklist.split("\n").map((l) => l.trim()).filter(Boolean),
                  );
                  setSaved(true);
                  setTimeout(() => setSaved(false), 1400);
                }}
              >
                Save list
              </button>
              <button onClick={loadCapture}>Refresh</button>
              <button
                className="danger"
                onClick={async () => {
                  if (!confirm("Delete everything recorded today?")) return;
                  await clearToday();
                  loadCapture();
                }}
              >
                Clear today
              </button>
            </div>
          </>
        ) : (
          <div className="faint">Checking for the extension…</div>
        )}
      </div>

      {/* ---------- target ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>The day it has to be in your head</h2>
        </div>
        <p className="faint" style={{ marginTop: 0 }}>
          Set this and the app forecasts what you will still recall on that date, and tells you
          which topics will have faded before it.
        </p>
        <div className="row" style={{ gap: 10 }}>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label>Called</label>
            <input
              type="text"
              value={s.targetLabel}
              onChange={(e) => update({ targetLabel: e.target.value })}
              placeholder="Interview"
            />
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <label>Date</label>
            <input
              type="date"
              value={s.targetDate}
              onChange={(e) => update({ targetDate: e.target.value })}
              style={{
                width: "100%",
                background: "var(--surface-2)",
                border: "1px solid var(--line)",
                borderRadius: 8,
                color: "var(--ink)",
                padding: "11px 13px",
                font: "inherit",
                fontSize: 14,
                colorScheme: "dark",
              }}
            />
          </div>
        </div>
        {s.targetDate && (
          <button className="ghost sm" style={{ marginTop: 12 }} onClick={() => update({ targetDate: "" })}>
            Clear target
          </button>
        )}
      </div>

      {/* ---------- assistant ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>Assistant</h2>
          <span className="mono">the Ask tab</span>
        </div>
        <div className="field">
          <label>About you</label>
          <textarea
            style={{ minHeight: 110 }}
            value={s.about}
            onChange={(e) => update({ about: e.target.value })}
            placeholder={
              "Junior QA engineer, about a year of experience, based in Hyderabad. " +
              "Looking for a first proper role at a startup — manual testing now, learning " +
              "automation. Not senior, so I don't want to be pitched for lead roles."
            }
          />
          <p className="faint" style={{ marginTop: 8 }}>
            The single highest-value box on this page. Without it the assistant gives generic
            advice; with it, everything is filtered through your actual level and goal.
          </p>
        </div>

        <div className="field">
          <label>Call it</label>
          <input
            type="text"
            value={s.assistantName}
            onChange={(e) => update({ assistantName: e.target.value })}
            placeholder="Friday"
          />
          <p className="faint" style={{ marginTop: 8 }}>
            It gets a fresh briefing of your streak, due items, weakest topics and target forecast
            on every message, so it answers from your actual state rather than guessing.
          </p>
        </div>
      </div>

      {/* ---------- profile ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>What you are tracking</h2>
        </div>
        <div className="row spread" style={{ marginBottom: 18 }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontSize: 14 }}>Write up finished days on their own</div>
            <div className="faint">
              Opening the app is the only action needed — yesterday is already summarised by the
              time you look. Turn this off to log manually from Tonight.
            </div>
          </div>
          <button
            className={`switch ${s.autoLog ? "on" : ""}`}
            onClick={() => update({ autoLog: !s.autoLog })}
            aria-label={s.autoLog ? "Disable automatic logging" : "Enable automatic logging"}
          />
        </div>

        <div className="field">
          <select
            value={s.profileId}
            onChange={(e) => update({ profileId: e.target.value as ProfileId })}
          >
            {PROFILE_LIST.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === "auto" ? "Automatic — work it out from my day" : p.name}
              </option>
            ))}
          </select>
          <p className="faint" style={{ marginTop: 8 }}>
            Leave this automatic. It reads the mix of what you actually did — reading, watching,
            dashboards, code — and adapts per day, so a study day and a build day are handled
            differently without you switching anything.
          </p>
        </div>

        {s.profileId === "custom" && (
          <>
            <div className="field">
              <label>Call it</label>
              <input
                type="text"
                value={s.customProfileName}
                onChange={(e) => update({ customProfileName: e.target.value })}
                placeholder="Guitar practice"
              />
            </div>
            <div className="field">
              <label>How should it break your day up?</label>
              <textarea
                style={{ minHeight: 90 }}
                value={s.customInstruction}
                onChange={(e) => update({ customInstruction: e.target.value })}
                placeholder="Each item is a technique or piece I practised. Ask me what the tricky bar was and how I was told to fix it."
              />
            </div>
          </>
        )}
      </div>

      {/* ---------- ai ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>Who does the summarizing</h2>
        </div>

        <label
          className={`choice ${s.aiProvider === "openrouter" ? "on" : ""}`}
          onClick={() => update({ aiProvider: "openrouter" })}
        >
          <input type="radio" checked={s.aiProvider === "openrouter"} readOnly />
          <div>
            <div className="choice-title">OpenRouter</div>
            <div className="choice-note">
              One key, many free models. Needed for the assistant.
            </div>
          </div>
        </label>

        <label
          className={`choice ${s.aiProvider === "gemini" ? "on" : ""}`}
          onClick={() => update({ aiProvider: "gemini" })}
        >
          <input type="radio" checked={s.aiProvider === "gemini"} readOnly />
          <div>
            <div className="choice-title">My own Google Gemini key</div>
            <div className="choice-note">Free tier covers daily use. No card required.</div>
          </div>
        </label>

        <label
          className={`choice ${s.aiProvider === "ollama" ? "on" : ""}`}
          onClick={() => update({ aiProvider: "ollama" })}
        >
          <input type="radio" checked={s.aiProvider === "ollama"} readOnly />
          <div>
            <div className="choice-title">Ollama on my own machine</div>
            <div className="choice-note">Fully offline. Nothing leaves your computer.</div>
          </div>
        </label>

        {s.aiProvider === "openrouter" ? (
          <div style={{ marginTop: 18 }}>
            <div className="field">
              <label>API key</label>
              <div className="row">
                <input
                  type="password"
                  style={{ flex: 1, minWidth: 210 }}
                  value={s.openRouterKey}
                  onChange={(e) => {
                    // Pasted keys often carry invisible characters that fetch
                    // refuses to put in a header. Strip them before storing.
                    const raw = e.target.value;
                    if (hasUnsafeChars(raw)) {
                      setRouterOk(false);
                      setRouterMsg(
                        "Removed some invisible characters that came along with the paste. Try loading models now.",
                      );
                    }
                    update({ openRouterKey: sanitizeKey(raw) });
                  }}
                  placeholder="sk-or-v1-…"
                />
                <button onClick={loadRouterModels} disabled={routerBusy || !s.openRouterKey}>
                  {routerBusy && <span className="spin" />}
                  {routerBusy ? "Checking" : "Load free models"}
                </button>
              </div>
              <p className="faint" style={{ marginTop: 8 }}>
                Free at{" "}
                <a
                  href="https://openrouter.ai/keys"
                  target="_blank"
                  rel="noreferrer"
                  style={{ borderBottom: "1px solid var(--line-strong)" }}
                >
                  openrouter.ai/keys
                </a>
                . Stored in this browser only and sent straight to OpenRouter — it is never written
                to the project, never committed, and never passes through a server.
              </p>
            </div>

            {routerMsg && <div className={`notice ${routerOk ? "ok" : "err"}`}>{routerMsg}</div>}

            <div className="field">
              <label>Model</label>
              {routerModels.length > 0 ? (
                <select
                  value={s.openRouterModel}
                  onChange={(e) => update({ openRouterModel: e.target.value })}
                >
                  {routerModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} — {Math.round(m.context / 1000)}k ctx
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={s.openRouterModel}
                  onChange={(e) => update({ openRouterModel: e.target.value })}
                />
              )}
              <p className="faint" style={{ marginTop: 8 }}>
                Only genuinely free models are listed, largest context first. A big context window
                matters here — a day of captured browsing plus a transcript is a long prompt.
              </p>
            </div>
          </div>
        ) : s.aiProvider === "gemini" ? (
          <div style={{ marginTop: 18 }}>
            <div className="field">
              <label>API key</label>
              <div className="row">
                <input
                  type="password"
                  style={{ flex: 1, minWidth: 210 }}
                  value={s.geminiKey}
                  onChange={(e) => update({ geminiKey: sanitizeKey(e.target.value) })}
                  placeholder="AIza…"
                />
                <button onClick={testKey} disabled={testing || !s.geminiKey}>
                  {testing && <span className="spin" />}
                  {testing ? "Checking" : "Test key"}
                </button>
              </div>
              <p className="faint" style={{ marginTop: 8 }}>
                Free at{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  style={{ borderBottom: "1px solid var(--line-strong)" }}
                >
                  aistudio.google.com/apikey
                </a>
                . Stored in this browser and sent straight to Google — it never passes through a
                Revison server, because there is no server.
              </p>
            </div>

            {testMsg && <div className={`notice ${testOk ? "ok" : "err"}`}>{testMsg}</div>}

            <div className="field">
              <label>Model</label>
              {models.length > 0 ? (
                <select
                  value={s.geminiModel}
                  onChange={(e) => update({ geminiModel: e.target.value })}
                >
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={s.geminiModel}
                  onChange={(e) => update({ geminiModel: e.target.value })}
                />
              )}
              <p className="faint" style={{ marginTop: 8 }}>
                Press <strong>Test key</strong> to load the exact list your key allows. A flash model
                is the right default — this task is easy and flash is fastest on the free tier.
              </p>
            </div>
          </div>
        ) : (
          <div style={{ marginTop: 18 }}>
            <div className="field">
              <label>Ollama host</label>
              <input
                type="text"
                value={s.ollamaHost}
                onChange={(e) => update({ ollamaHost: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Model</label>
              <input
                type="text"
                value={s.ollamaModel}
                onChange={(e) => update({ ollamaModel: e.target.value })}
                placeholder="llama3.1"
              />
            </div>
            <p className="faint">
              Ollama blocks browser requests by default. Start it with{" "}
              <code>OLLAMA_ORIGINS=* ollama serve</code> so this page can reach it.
            </p>
          </div>
        )}
      </div>

      {/* ---------- data ---------- */}
      <div className="card">
        <div className="card-head">
          <h2>Your data</h2>
        </div>
        <p className="faint" style={{ marginTop: 0 }}>
          Sessions, items and reviews live in this browser&rsquo;s local storage. Clearing browser
          data deletes them, so export now and then.
        </p>
        <div className="row">
          <button onClick={download}>Export everything</button>
          <button onClick={() => fileRef.current?.click()}>Import a file</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importFile(f);
            }}
          />
          <button className="danger" onClick={wipe}>
            Delete all data
          </button>
        </div>
      </div>

      <div className="row">
        <button
          className="ghost"
          onClick={() => {
            if (confirm("Reset settings to defaults? Logged data is not touched.")) {
              storage.saveSettings(DEFAULT_SETTINGS);
              setS(DEFAULT_SETTINGS);
            }
          }}
        >
          Reset settings
        </button>
      </div>
    </div>
  );
}
