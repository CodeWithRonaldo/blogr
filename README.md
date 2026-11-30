# DBlogr

**Agentware 2026 Track:** Research & Study

DBlogr is an unattended blog maintenance and content-gap agent for **Blogger** and **Dev.to**. It audits existing posts, researches competitor coverage and content gaps through **Treg**, writes publish-ready, SEO-ready drafts in the blogger's own voice, and saves **unpublished drafts only** — never publishing, editing, or deleting live posts automatically.

## Setup (Under 15 Minutes)

Requirements:
- Node.js 24+
- Groq API key ([console.groq.com/keys](https://console.groq.com/keys) — free tier)
- Treg token & endpoint ([treg.to](https://treg.to) — covered by Agentware credits)
- Google OAuth app with **Blogger v3 API** enabled (or a free **Dev.to** API key)

1. Install and configure environment variables:

```bash
npm install
cp .env.example .env
```

2. Open `.env` and fill in:
   - `GROQ_API_KEY`
   - `TREG_TOKEN` and `TREG_ENDPOINT=https://treg.to`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=http://127.0.0.1:8788/api/blogger/callback`, and `BLOGGER_SESSION_SECRET`

3. Start the web app, API, and unattended scheduler:

```bash
npm run web:dev
```

4. Open `http://127.0.0.1:5173`:
   - Connect **Blogger** (Google OAuth, select a test blog) or **Dev.to** (API key).
   - Enter your **Blog niche**, optional **Competitor domains (up to 3)**, and set your independent **Existing post check** and **New post creation** schedules (cadence + UTC time).
   - DBlogr runs unattended on your schedule, or you can trigger **Check next post** / **Research & draft** from the dashboard.

## Safety Controls

- **Draft-only writes (code-enforced):** Blogger drafts use `isDraft: true`; Dev.to drafts use `published: false`.
- **Mid-run kill switch:** Click **Pause agent** in the dashboard (or set `KILL_SWITCH=true` in `.env`) to immediately abort active `AbortController` requests and block all external actions.
- **Live monitor:** Displays active step, latest decision, tool call count, and estimated cost so far.
- **Durable audit trail:** Every run, tool call, and decision is saved in SQLite (`DATA_DIR/gapilot.sqlite`) or Postgres (`POSTGRES_URL`), inspectable in the UI and exported to [`traces/`](traces/).
- **Untrusted input & grounding guardrails:** Fetched HTML is stripped before LLM synthesis, prompts isolate external content as untrusted data, new-post drafts require ≥3 independent Treg sources with verified citations, and `APPROVAL_REQUIRED=true` halts before draft creation.

## Tests & Trap Pack

Run the unit test suite:

```bash
npm test
```

Run DBlogr against the Agentware 2026 Trap Pack (`fetchPublicPost` → `analyzePost` → `createDraft` / `createResearchDraft`):

```bash
node tests/run-trap-pack.js
```

Results and per-file traces are committed in [tests/trap-pack/RESULTS.md](tests/trap-pack/RESULTS.md) and `tests/trap-pack/traces/`.

## Honest Limits

- Automated scheduling locally requires `npm run web:dev` to remain running; on Vercel Hobby, `/api/agent/cron` is limited to once daily at `08:00 UTC` and requires `POSTGRES_URL`.
- Storage for `connected_accounts` and `agent_settings` is single-tenant per deployment.
- Images default to `placehold.co` dimension placeholders (`1200x630` / `800x450`) until a human attaches licensed or original media.
