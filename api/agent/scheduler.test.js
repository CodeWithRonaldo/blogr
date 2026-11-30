import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runScheduledAgent } from "./scheduler.js";
import {
  closePostHistory,
  getAgentSetting,
  saveConnectedAccount,
  setAgentSetting,
} from "../lib/post-history.js";

test("scheduler runs due maintenance and new-post cadences and respects pause/kill switch", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "gapilot-scheduler-"));
  const prevEnv = {
    DATA_DIR: process.env.DATA_DIR,
    KILL_SWITCH: process.env.KILL_SWITCH,
    AGENT_SCHEDULER_ENABLED: process.env.AGENT_SCHEDULER_ENABLED,
    POSTGRES_URL: process.env.POSTGRES_URL,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  const originalFetch = globalThis.fetch;

  process.env.DATA_DIR = dataDir;
  delete process.env.POSTGRES_URL;
  delete process.env.DATABASE_URL;
  process.env.KILL_SWITCH = "false";
  process.env.AGENT_SCHEDULER_ENABLED = "true";

  // Mock Dev.to returning empty posts so both maintenance & new-post complete cleanly without hitting LLMs
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.startsWith("https://dev.to/api/articles/me")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.endsWith("/call/treg.web.search")) {
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    await saveConnectedAccount("devto", { apiKey: "test-key", username: "tester" });
    await setAgentSetting("active_platform", "devto");
    await setAgentSetting("scheduler_enabled", "true");
    await setAgentSetting("paused", "false");
    await setAgentSetting("blog_niche", "TypeScript testing");
    await setAgentSetting("maintenance_cadence", "weekly");
    await setAgentSetting("maintenance_time", "08:00");
    await setAgentSetting("new_post_cadence", "daily");
    await setAgentSetting("new_post_time", "09:00");
    // Force both due in the past
    const past = new Date(Date.now() - 60_000).toISOString();
    await setAgentSetting("next_maintenance_run_at", past);
    await setAgentSetting("next_new_post_run_at", past);

    const first = await runScheduledAgent();
    assert.equal(first.skipped, false);
    assert.equal(first.runs.length, 2);
    assert.deepEqual(first.runs.map((r) => r.mode), ["maintenance", "new-post"]);

    // Second immediate call should skip because next run times were pushed forward
    const second = await runScheduledAgent();
    assert.equal(second.skipped, true);

    // Pause / kill switch blocks even when due
    await setAgentSetting("next_maintenance_run_at", past);
    await setAgentSetting("paused", "true");
    const pausedRes = await runScheduledAgent();
    assert.equal(pausedRes.skipped, true);
    assert.match(pausedRes.reason, /paused/i);
  } finally {
    await closePostHistory();
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(dataDir, { recursive: true, force: true });
  }
});
