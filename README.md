# DBlogr

**Agentware 2026 Track:** Research & Study

DBlogr is an unattended **competitor-spy and content-gap blogging agent** for **Sandbox Blog**, **Blogger**, and **Dev.to**. It learns your blog's niche and writing style, spies on competitor coverage via **Treg**, identifies uncovered topic gaps, writes publish-ready, SEO-ready drafts, and saves **unpublished drafts only** — never publishing, editing, or deleting live posts automatically.

## Judge Quickstart (Under 5 Minutes — No OAuth Required)

Requirements:
- Node.js 24+
- Groq API key ([console.groq.com/keys](https://console.groq.com/keys) — free tier)
- Treg token & endpoint ([treg.to](https://treg.to) — covered by Agentware credits)

1. Install and configure environment variables:

```bash
npm install
cp .env.example .env
```

2. Open `.env` and fill in `GROQ_API_KEY` and `TREG_TOKEN` (no Google OAuth or Dev.to key needed for Sandbox mode).

3. Start the web app, API, live terminal logger, and unattended scheduler:

```bash
npm run web:dev
```

4. Open `http://127.0.0.1:5173`:
   - Select **Sandbox Blog** (instant local demo blog with 3 sample posts — no personal credentials required).
   - Set your **Blog niche**, optional **Competitor domains (up to 3)**, and your **Automated run schedule (UTC)**, then click **Connect Sandbox & open dashboard**.
   - Click **Find opportunity & draft** (or let the scheduler fire automatically) and watch both the **Live monitor** in the UI and the **formatted `[DBlogr]` logs** streaming in your terminal.
   - Click **Pause agent** mid-run to verify the `AbortController` kill switch cancels in-flight requests immediately.

*(Optional: to connect a real **Blogger** account or **Dev.to** account instead, select **Blogger** or **Dev.to** on the first screen and add your Google OAuth / Dev.to credentials to `.env`.)*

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
