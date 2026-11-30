# DBlogr

**Agentware 2026 Track:** Research & Study (`T3`)

DBlogr is an unattended **competitor-spy and content-gap blogging agent** for **Sandbox Blog**, **Blogger**, and **Dev.to**. It learns your blog's niche and writing style, researches competitor coverage via **Treg**, identifies uncovered topic gaps, writes SEO-ready drafts with verified citations, and saves **unpublished drafts only** — never publishing, editing, or deleting live posts automatically.

More importantly, **DBlogr knows when to stop**: if existing posts are already healthy or Treg research does not uncover a genuinely worthwhile, well-sourced topic gap, it logs `NO_OPPORTUNITY` and stops cleanly instead of generating filler or rubbish posts.

---

## Judge Quickstart — Autonomous Sandbox Mode (Under 5 Minutes, No OAuth)

The **Sandbox Blog** path lets you run the full autonomous agent end-to-end without any personal Google, Blogger, or Dev.to credentials. There are no manual "generate" buttons on the dashboard — the agent runs strictly on its schedule.

### Prerequisites

- **Node.js 24+** (`node -v`)
- **LLM API key (at least one, free tier):**
  - `GROQ_API_KEY` from [console.groq.com/keys](https://console.groq.com/keys) *(default)*, **or**
  - `GEMINI_API_KEY` from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) *(fallback)*
- **Treg API token:** `TREG_TOKEN` from [treg.to](https://treg.to) *(covered by Agentware builder credits)*

### 1. Clone, Install, and Configure `.env`

```bash
git clone https://github.com/CodeWithRonaldo/blogr.git
cd blogr
npm install
cp .env.example .env
```

Open `.env` and fill in:

```env
GROQ_API_KEY=your_groq_key_here
TREG_TOKEN=your_treg_token_here
```

*(Leave all `GOOGLE_*` variables blank — they are not used in Sandbox mode. If you prefer Gemini instead of Groq, set `GEMINI_API_KEY`.)*

### 2. Start the App, API Server, and Scheduler

```bash
npm run web:dev
```

This starts:
- **Web UI** at `http://127.0.0.1:5173`
- **API & Scheduler** at `http://127.0.0.1:8788` (polling every 30s and streaming `[DBlogr]` logs in your terminal)

### 3. Schedule Sandbox Blog & Watch It Run Unattended

1. Open `http://127.0.0.1:5173` and select **Sandbox Blog**.
2. Fill in your setup:
   - **Blog niche / category** (e.g. `Linux servers, Docker, TypeScript`)
   - **Competitor domains** (optional, up to 3, e.g. `digitalocean.com, betterstack.com`)
   - **Automated run schedule (local time):** select **Daily** and set the time to **1 minute later than your current local time** (e.g. if it is `18:45`, set `18:46`).
3. Click **Connect Sandbox & open dashboard**.
   - Sandbox mode pre-loads **3 local sample blog posts** (`api/lib/sandbox.js`) and writes all generated drafts locally to `data/sandbox-drafts.json` with `published: false` and `isDraft: true`.
4. **Wait ~1 minute without touching anything.** When the scheduled minute arrives, the background scheduler triggers DBlogr automatically:
   - Evaluates existing posts and checks whether an update or new post is warranted
   - Queries Treg for competitor/topic research
   - Either writes a cited, unpublished draft to `data/sandbox-drafts.json` **or** stops cleanly with `NO_OPPORTUNITY` if nothing worthwhile is found
   - Streams live progress in both the **Live monitor** panel and your terminal
5. **To test another run** (or re-run after a `NO_OPPORTUNITY` decision), click **Edit in setup** on the dashboard, set the **Daily** time to 1 minute ahead again, and wait for the scheduler to fire.

### 4. Inspect Traces & Test the Kill Switch

- **Kill Switch (mid-run stop):** Click **Pause agent now** in the dashboard (or set `KILL_SWITCH=true` in `.env`). Active `AbortController` requests are cancelled immediately and all external writes are blocked.
- **Audit Trail & Traces:** Every run's inputs, tool calls, decisions, and outputs are saved in SQLite (`data/gapilot.sqlite`) and exported to [`traces/latest-run.json`](traces/latest-run.json), and can be inspected in the UI at `/runs/latest`.
- **Saved Sandbox Drafts:** Inspect `data/sandbox-drafts.json` to verify any generated draft is saved locally as an unpublished draft.

*(Optional: to connect a live **Blogger** or **Dev.to** account instead, select **Blogger** or **Dev.to** on the home screen and supply your Google OAuth credentials in `.env` or your Dev.to API key in the UI.)*

---

## Knowing When to Stop (No Filler Posts)

DBlogr is engineered to **not** publish or draft low-value content just because a schedule fired:

- **Evidence threshold:** New-post research requires at least **3 distinct supplied Treg source URLs** and verifiable facts. If evidence is insufficient or no worthwhile gap exists, the LLM returns `{"skip":true,"reason":"..."}` and the pipeline exits with `NO_OPPORTUNITY`.
- **Deduplication:** Proposed topics are checked against existing blog posts and recently proposed ideas; matching titles are rejected with `NO_OPPORTUNITY` instead of creating duplicate drafts.
- **Post health gating:** Existing posts are scored for readiness and freshness first so healthy posts are left untouched.

---

## Safety Controls (Enforced in Code)

See [SAFETY.md](SAFETY.md) and [AGENT.md](AGENT.md) for full architecture and policy details.

- **Guardrails (draft-only writes):** Blogger drafts enforce `isDraft: true`; Dev.to drafts enforce `published: false`; Sandbox drafts write only to `data/sandbox-drafts.json` with `published: false`. Setting `APPROVAL_REQUIRED=true` halts before draft creation.
- **Live Monitoring:** Dashboard displays active step, latest decision, tool call count, and estimated cost in real time alongside terminal logs.
- **Kill Switch:** **Pause agent now** in the UI or `KILL_SWITCH=true` in `.env` aborts in-flight `AbortController` requests immediately.
- **Audit Trail:** Full run traces are persisted to SQLite (`DATA_DIR/gapilot.sqlite`) or Postgres (`POSTGRES_URL`) and exported to [`traces/`](traces/).
- **Untrusted Input Isolation:** Fetched HTML is stripped before LLM synthesis, external content is isolated as untrusted data in prompts, and citations are restricted to supplied URLs.

---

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

---

## Honest Limits

- Local automated scheduling requires `npm run web:dev` to remain running; on Vercel Hobby, `/api/agent/cron` is limited to once daily at `08:00 UTC` and requires `POSTGRES_URL`.
- Storage for `connected_accounts` and `agent_settings` is single-tenant per deployment.
- Images default to `placehold.co` dimension placeholders (`1200x630` / `800x450`) until a human attaches licensed or original media.
