# DBlogr Agent

**Track:** Research & Study  
**One-line pitch:** An unattended blog maintenance and content-gap agent that audits existing posts, researches competitor coverage via Treg, and saves SEO-ready unpublished drafts with a live monitor, audit trail, and mid-run kill switch.

## Models & Research Providers

- **Treg (`treg.web.search`):** Performs all open-web research, competitor coverage discovery, and source retrieval.
- **Groq (`openai/gpt-oss-120b`):** Synthesizes SEO-ready, style-matched drafts grounded strictly in Treg source summaries and the connected blog's existing posts. The LLM never browses the web.
- **Gemini (`gemini-3.8-flash`):** Configured fallback model in CLI mode (`src/llm.ts`) if Groq fails; the web server (`api/lib/pipeline.js`) uses Groq directly.

## Tools

- **Public URL / Blog Post Fetcher:** Reads public blog pages and strips HTML before LLM synthesis.
- **Readiness Analyzer (`analyzePost`):** Scores title, word count, heading hierarchy, source links, labels, image alt text, and post age (`READY`, `NEEDS_MINOR_UPDATE`, `NEEDS_REWRITE`).
- **Treg Web Search (`searchTreg`):** Searches competitor domains (`site:<domain> <niche>`) and niche developments, deduplicating by host and excluding the connected blog's own domain.
- **Style-Matched Draft Generator:** Writes platform-aware (`Blogger` HTML or `Dev.to` Markdown), em-dash-free, SEO-ready drafts with `placehold.co` dimension placeholders and verified Treg citations.
- **Draft Publishers (Draft-Only):** `blogger.posts.insert` (`isDraft: true`) and `createDevtoDraft` (`published: false`).
- **Dual-Cadence Unattended Scheduler (`api/agent/scheduler.js`):** Runs `maintenance` and `new-post` on independent schedules (`daily`, `3x_weekly`, `weekly`, `biweekly`, `monthly`, `off`) and preferred UTC times.
- **Durable State & Audit Store (`api/lib/post-history.js`):** Stores post assessments, proposed research ideas, encrypted connected accounts, agent settings, and full run traces (`agent_runs`) in SQLite locally or Postgres on Vercel.

## Permissions

- **Read:** Public blog pages, connected Blogger/Dev.to post lists, and Treg web search results.
- **Write:** Creates **unpublished drafts only** (`isDraft: true` on Blogger, `published: false` on Dev.to), plus local/Postgres state and traces.
- **Never:** Never publishes, edits, deletes, or schedules live articles; never sends emails or messages to third parties.

## Failure & Stop Behavior

- **Kill switch (`KILL_SWITCH=true` or Pause button):** Immediately aborts active `AbortController` signals, cancelling pending `fetch()` and API calls mid-run, and blocks all new runs.
- **No credentials:** Fails clearly before external calls.
- **Ready post (maintenance):** Returns `NO_ACTION` without calling Treg or the LLM.
- **No due posts (maintenance):** Returns `NO_POSTS_DUE` cleanly.
- **Insufficient research / duplicate topic (new post):** Returns `NO_OPPORTUNITY` without calling the LLM (when `< 3` independent Treg sources) or without creating a draft.
- **Provider failure:** Preserves the error and tool trace in `agent_runs`.
