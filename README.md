# Revison

**Live: https://realitycheckvercel-blip.github.io/revision/**

Context restore for humans. Load yesterday back in three minutes.

Evening: dump what you did. Morning: get a brief plus a few recall checks, so you find out
what you actually know instead of assuming.

## Running it

```bash
npm install
npm run dev        # http://localhost:3000
```

Then open Settings and paste a free Gemini key from
[aistudio.google.com/apikey](https://aistudio.google.com/apikey), or point it at a local Ollama.

## The capture extension (this is the point)

Without it, Revison is a note app you have to feed by hand. With it, Tonight arrives pre-filled.

Install once, free, no store account:

1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**, top right.
3. Click **Load unpacked** and pick the `extension/` folder in this repo.

### What it records, and why it isn't a scraper

Dumping page text works for a tutorial and is useless for a trading terminal, where the text is
numbers that change every second. So the observer classifies the page first, then keeps only the
evidence that suits it:

| Page type | What is kept |
| --- | --- |
| `article` | blocks your cursor rested on, what you highlighted, scroll depth |
| `video` | title, channel, how far through you got |
| `code` | repo/file context and what you clicked |
| `dashboard` | **no page text at all** — only what you searched and clicked |
| `search` | the query; the results page is discarded |
| `social` | nothing unless you highlighted something |

Detection is behavioural, not a hardcoded site list: a page that rewrites itself faster than
~12 mutations a second, or is mostly grids and numbers rather than prose, is a live app.

Attention signals, strongest first: text you **selected or copied**, blocks your **cursor rested
on** for over a second, **searches** you typed, **controls** you clicked. Mouse position is never
stored — only which block of content it settled on, because coordinates mean nothing tomorrow.

Time is *focused* time: the tab must be visible, the window focused, and you must have moved or
typed within the last minute. Leaving a tab open overnight records nothing.

Password, email, phone and payment fields are never read, and anything resembling a key, wallet
address, email or card number is redacted before it is stored. Mail, chat, banking, and login
sites are blocked out of the box, and the blocklist is editable in the app or the popup.

On the Tonight page, **Pull from browser** turns that into an editable draft. You delete the noise
and add what the browser could not see — meetings, a book, thinking on a walk.

Firefox and Edge publish extensions for free if you want to share it later; the Chrome Web Store
charges a one-time $5.

## Cost

Zero. There is no server and no database — the app is static, your data lives in your browser's
local storage, and the one AI call goes straight from your browser to your own provider with your
own key.

## Deploying (free)

**GitHub Pages** — already wired up. `.github/workflows/deploy.yml` builds a static export and
publishes it on every push to `main`. One-time setup: repo **Settings → Pages → Source →
GitHub Actions**. Nothing else; there are no environment variables or secrets to add, because
there is no server.

The export sets `basePath: /revision` only when `GITHUB_PAGES=true`, so local `npm run dev`
still runs at `http://localhost:3000` with no prefix. `public/.nojekyll` stops Pages' Jekyll
step from discarding the `_next/` bundle.

**Vercel** — alternatively, import the repo at [vercel.com/new](https://vercel.com/new) and
accept the defaults.

## Architecture

Two interfaces are the whole design:

- `lib/storage/types.ts` — `StorageAdapter`. Currently `local.ts` (browser localStorage).
  A Postgres or Supabase backend is one more file, with no feature code touched.
- `lib/ai/types.ts` — `AIAdapter`. Currently `gemini.ts` and `ollama.ts`.

Domains are config, not code: `lib/profiles.ts` holds study / work / research / media / custom.
Same pipeline, different prompt and different wording.

## Data model

| Table | Holds |
| --- | --- |
| `sessions` | one evening dump plus its summary, stop point, next actions |
| `items` | the unit of knowledge — label, body, recall question, confidence, next review date |
| `reviews` | one row per answered check |

`items.confidence` is the retained asset. It answers "how much do I actually know?"

## Security

A user-supplied API key is a credential. It is written to this browser's local storage and sent
only to the provider it belongs to. It is never proxied, logged, or synced anywhere. Keep it that
way if you add a backend: move the *storage* to a server before you ever move the *key*.
