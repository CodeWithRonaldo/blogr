# DBlogr Safety Controls

Every guardrail below is **enforced in code**, not just in prompts.

## 1. Draft-Only Guardrails (Code-Enforced)

- **Blogger:** `blogger.posts.insert` in [api/run.js](api/run.js) and [api/blogger/draft.js](api/blogger/draft.js) hardcodes `isDraft: true`. DBlogr never calls `publish`, `update`, or `delete` on live posts.
- **Dev.to:** `createDevtoDraft` in [api/lib/devto.js](api/lib/devto.js) hardcodes `published: false`.
- **Approval gate:** Setting `APPROVAL_REQUIRED=true` in `.env` blocks automatic draft creation and stops runs in review/preview mode.
- **Grounding & citation enforcement:** `validateResearchDraft` in [api/lib/pipeline.js](api/lib/pipeline.js) rejects any new-post draft under 300 words, any draft citing fewer than 3 distinct Treg source URLs, or any draft containing an external URL not returned by Treg.
- **Originality thresholds (CLI):** [src/cli.ts](src/cli.ts) blocks drafts exceeding `0.18` source similarity or `0.35` original-post similarity.

## 2. Mid-Run Kill Switch

- **Runtime Pause (`POST /api/agent/pause` / Dashboard "Pause agent"):** Sets `paused = true` in runtime state and persistent `agent_settings`, and immediately calls `abortActiveRun()` in [api/lib/runtime-state.js](api/lib/runtime-state.js), triggering `AbortController.abort()` across all in-flight `fetch()`, Treg, Groq, Dev.to, and Blogger API calls.
- **Environment Kill Switch (`KILL_SWITCH=true`):** Checked at the start of every API endpoint, scheduler tick (`runScheduledAgent`), and CLI command (`assertRunActive`), rejecting runs with HTTP `403` before any external call.

## 3. Live Monitoring

- `GET /api/agent/status` and the Dashboard **Live monitor** poll every 1.5s to display `activeRun.step`, `paused` state, `schedulerEnabled`, `nextScheduledRunAt`, and `recentEvents`.

## 4. Durable Audit Trail

- Every manual and scheduled run records a structured `trace` (`id`, `startedAt`, `finishedAt`, `toolCalls`, `destination`, `error`) and `result` into the `agent_runs` table in SQLite (`DATA_DIR/gapilot.sqlite`) or Postgres (`POSTGRES_URL`), inspectable via `/runs/:runId` in the UI and exported to `traces/`.
- `post_history` and `research_ideas` track every assessed post hash and proposed topic to prevent duplicate work.

## 5. Untrusted Input & Credential Hygiene

- External web pages and Treg search snippets are treated as untrusted data: `fetchPublicPost()` strips HTML tags before LLM input, and prompts explicitly isolate untrusted content from system instructions.
- Secrets live only in `.env` (never in git). Blogger OAuth tokens are stored in encrypted HTTP-only cookies and AES-256-GCM encrypted `connected_accounts` rows using `BLOGGER_SESSION_SECRET`. Dev.to API keys are kept in browser `sessionStorage` for interactive sessions.

## 6. Known Limitations

- The readiness score (`analyzePost`) is heuristic and does not replace human editorial judgment.
- `blog_niche`, `competitor_domains`, and `connected_accounts` are single-tenant per deployment.
- Image slots default to `placehold.co` dimension placeholders (`1200x630` / `800x450`) until a human attaches licensed or original media.
