# Revison — Plan

## Problem

Every day people burn energy re-entering yesterday's context. The work is done, but the *state* is gone. Next morning feels overwhelming, so they either re-do old ground (wasteful) or skip it (false confidence).

Two failures, not one:
1. **Lost context** — "where was I, what did I cover"
2. **Unknown coverage** — "I think I know it, but I never verified"

A summary fixes (1). Only active recall fixes (2). Most journal/notes apps stop at (1). That's the gap.

## Positioning

> Context restore for humans. Load yesterday back in 3 minutes.

Not a note app. Not a todo app. A **daily re-entry ritual**.

## Two loops

**Evening loop (capture + compress)** — 2 min
- User dumps what they did (typed, pasted, voiced, or auto-captured)
- System writes a structured session record + short summary

**Morning loop (restore + verify)** — 3 min
- Brief: what you did, where you stopped, what's next
- 3 recall probes on older material (spaced)
- User self-rates → confidence map updates

Confidence map is the retained asset. It answers "how much do I actually know."

## Dynamic domains

Do NOT hardcode "study". Domain lives in a **profile** — a config object, not code.

```
Profile {
  id: "study" | "work" | "research" | "media" | custom
  entity_labels: ["topic", "concept"]     // what a session is made of
  summary_prompt: string                   // domain-tuned LLM instruction
  recall_mode: "quiz" | "resume" | "thread" | "none"
  fields: [ ...extra structured fields ]
}
```

Built-in profiles at launch:

| Profile | Session = | Recall mode | Morning brief shows |
|---|---|---|---|
| Study / interview prep | topics covered | quiz (Q&A) | weak topics first |
| Work / build | tasks, files, decisions | resume | where you stopped + next action |
| Research | sources, open questions | thread | unanswered questions |
| Media (movies/books) | episodes, plot threads | thread | where you left off, who's who |
| Custom | user-defined | user picks | generic |

Same pipeline. Different prompt + different render. That's the whole "dynamic" story — don't over-engineer it into a plugin system on day one.

## Architecture

```
[ Capture sources ]  ->  [ Event store ]  ->  [ Summarizer ]  ->  [ Recall engine ]  ->  [ Surfaces ]
   manual text            local DB            LLM call           scheduler + probes     brief / quiz
   paste / file           append-only         profile prompt     SM-2-ish spacing       search
   browser ext (P2)                                              confidence scores
   active-window (P3)
```

**Capture** — pluggable source interface. Each source emits raw `Activity` rows.
**Store** — append-only `sessions` + `items` + `reviews`. Never mutate history; summaries are derived.
**Summarizer** — one LLM call per session close. Input: raw activity + profile prompt. Output: structured JSON (summary, items[], stop_point, next_actions[], probe_candidates[]).
**Recall engine** — schedules probes. Start with SM-2 lite: interval doubles on "knew it", resets on "didn't".
**Surfaces** — morning brief, quiz cards, timeline search.

### Data model (v1)

```
session   id, user_id, profile_id, started_at, ended_at, raw_text, summary, stop_point, next_actions[]
item      id, session_id, label, body, kind, confidence (0-1), last_reviewed_at, next_review_at, ease
review    id, item_id, reviewed_at, outcome (again|hard|good|easy)
activity  id, session_id, source, ts, payload   -- only when auto-capture lands
```

`item` is the unit of knowledge. Confidence lives there. That table is the product.

## Storage and AI: bring-your-own vs default

### The cost reality

Storage is negligible; AI is the real cost driver. Sell them as separate choices.

Per user per day: ~1–3 KB raw dump + 0.5 KB summary + ~2 KB items + ~0.15 KB reviews ≈ **5 KB/day**, or **1.8 MB/year**. A 500 MB free-tier Postgres holds roughly 270 user-years.

One summarize call/day (~2.5K in, ~800 out):

| Model | $/MTok in / out | Per user/day | Per user/month |
|---|---|---|---|
| Haiku 4.5 | $1 / $5 | $0.0065 | ~$0.20 |
| Sonnet 5 | $3 / $15 | $0.02 | ~$0.60 |
| Opus 5 | $5 / $25 | $0.033 | ~$1.00 |

**BYO database is a trust feature. BYO AI key is the cost feature.**

### Three tiers

| Tier | Data | AI | For |
|---|---|---|---|
| Local | IndexedDB / SQLite on device | own key, or Ollama offline | privacy-first users; costs us nothing |
| BYO | their Postgres / Supabase URL | own key | developers, teams, cross-device sync |
| Default | our DB | our key, quota'd | everyone else; we absorb the cost |

Free AI options that genuinely exist today: Gemini free tier, Groq free tier, OpenRouter free models, and Ollama running locally.

### Two adapters, nothing else

```ts
interface StorageAdapter {
  saveSession(s: Session): Promise<string>
  getSessions(from: Date, to: Date): Promise<Session[]>
  saveItems(items: Item[]): Promise<void>
  getDueItems(today: Date, limit: number): Promise<Item[]>
  recordReview(r: Review): Promise<void>
  exportAll(): Promise<Blob>
  wipeAll(): Promise<void>
}

interface AIAdapter {
  summarize(input: { rawText: string; profile: Profile }): Promise<{
    summary: string
    items: Item[]
    stopPoint: string
    nextActions: string[]
    probes: Probe[]
  }>
}
```

Implementations: `Local` (IndexedDB), `Postgres` (their URL), `Supabase`, `Cloud` (ours) for storage; `Anthropic`, `Gemini`, `Groq`, `Ollama`, `Cloud` for AI. The app talks only to the interfaces, so each adapter is ~150 lines and features are written once. SQLite and Postgres share near-identical DDL — one migration file serves both.

### Credential handling (non-negotiable)

A user-supplied API key or database URL is a credential and must never reach our backend:

- Store it in the user's browser (localStorage) only.
- Never proxy it through our server, never log it, never sync it.
- Say so in the UI, directly under the input.

The moment a user's key touches our infrastructure it becomes our liability and our breach.

## Auto-capture — the real fork

Manual logging is honest but people quit in a week. Auto-capture is sticky but heavy (permissions, privacy, platform work).

Staged answer:
- **P1: manual + assisted.** Type/paste a dump. Low friction, zero permissions, proves the loop is worth doing at all.
- **P2: browser extension.** Reads *your own* history/tabs for the day, groups by domain, pre-fills the evening dump. Biggest ratio of value to effort — most knowledge work happens in a browser.
- **P3: desktop agent.** Active-window titles, edited files, git commits. Highest signal, highest cost, real privacy surface.

Ship P1 first. If P1's loop isn't valuable manually, auto-capture only automates something nobody wanted.

## Privacy stance (decide now, it constrains everything)

This app eats a log of a person's entire day. Non-negotiables:
- Raw activity stays local by default
- Only the text needed for summarization leaves the device, and only on explicit opt-in
- One-click export + one-click wipe
- No third-party analytics on content

If a local-model option (Ollama) is offered later, this becomes a selling point, not a cost.

## MVP scope (v0.1) — cut hard

In:
- Web app, single user, email or local-only auth
- Profile picker (study / work / custom)
- Evening: text dump → LLM → structured summary + extracted items
- Morning brief: yesterday's summary, stop point, next actions
- 3 recall probes/day, self-rated, confidence map updates
- Timeline view + text search

Out (deliberately):
- Auto-capture, teams, sharing, mobile app, integrations, notifications beyond one daily reminder, rich editor, tags taxonomy

Success test: *do you personally use it 7 days straight for your QA prep, without me nagging you.* If no, fix the loop before adding surface.

## Stack recommendation

- Next.js (App Router) + TypeScript — one repo covers web app and later the extension's backend
- SQLite (better-sqlite3) locally / Postgres when hosted — same schema
- Claude API for summarization + probe generation, structured JSON output
- Tailwind + shadcn/ui — speed, not novelty
- Extension later reuses the same API routes

Rationale: one language, one deploy, extension bolts on without a rewrite.

## Phases

| Phase | Ships | Rough size |
|---|---|---|
| P0 | Schema + session capture + LLM summarize, CLI or ugly UI | small |
| P1 | Morning brief + recall probes + confidence map, usable UI | medium |
| P2 | Browser extension pre-fill, profiles beyond study/work | medium |
| P3 | Desktop capture, local model option, sharing | large |

## Open questions

1. Form factor priority — web app first, or extension first?
2. Cloud-hosted for other users, or local-only for you first?
3. Recall probes: LLM-generated questions, or user writes their own?
4. Reminder mechanism — email, browser notification, or none (pull-only)?
