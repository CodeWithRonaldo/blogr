import { randomUUID } from "node:crypto";
import runHandler from "../run.js";
import { encryptCredentials } from "../lib/blogger.js";
import { computeNextRunAt } from "./settings.js";
import { recordEvent } from "../lib/runtime-state.js";
import {
  getAgentSetting,
  getConnectedAccount,
  releaseSchedulerLock,
  setAgentSetting,
  tryAcquireSchedulerLock,
} from "../lib/post-history.js";

const LOCK_KEY = "daily-agent-run";

function requestForAccount(platform, account) {
  const request = {
    method: "POST",
    headers: {},
    body: {
      platform,
      mode: "new-post",
      autonomous: true,
    },
  };
  if (platform === "blogger") {
    if (!account?.credentials || !account.blogId) {
      throw new Error("The connected Blogger account has no selected blog");
    }
    const cookie = encryptCredentials({
      credentials: account.credentials,
      blogId: account.blogId,
    });
    request.headers.cookie = `gapilot_blogger=${encodeURIComponent(cookie)}`;
    return request;
  }
  if (platform === "devto") {
    if (!account?.apiKey) throw new Error("The connected Dev.to account has no API key");
    request.body.apiKey = account.apiKey;
    return request;
  }
  if (platform === "sandbox") {
    return request;
  }
  throw new Error("No supported platform is selected for scheduled runs");
}

function isDue(nextAtIso, nowMs) {
  if (!nextAtIso) return true;
  const parsed = Date.parse(nextAtIso);
  return !Number.isFinite(parsed) || parsed <= nowMs;
}

export async function runScheduledAgent() {
  if (process.env.KILL_SWITCH === "true" || process.env.AGENT_SCHEDULER_ENABLED === "false") {
    return { skipped: true, reason: "Scheduler is disabled or the kill switch is active" };
  }
  if (await getAgentSetting("paused", "false") === "true") {
    return { skipped: true, reason: "Agent is paused" };
  }
  if (await getAgentSetting("scheduler_enabled", "false") !== "true") {
    return { skipped: true, reason: "Unattended schedule has not been enabled" };
  }

  const cadence = await getAgentSetting("new_post_cadence", "weekly");
  const timeStr = await getAgentSetting("new_post_time", "09:00");
  if (cadence === "off") {
    return { skipped: true, reason: "Automated schedule is turned off" };
  }

  const nextNewPostAt = await getAgentSetting("next_new_post_run_at", "");
  if (!isDue(nextNewPostAt, Date.now())) {
    return {
      skipped: true,
      reason: "The next scheduled run is not due yet",
      nextScheduledRunAt: nextNewPostAt,
    };
  }

  const ownerId = randomUUID();
  if (!await tryAcquireSchedulerLock(LOCK_KEY, ownerId)) {
    return { skipped: true, reason: "Another scheduled run is already active" };
  }

  try {
    if (await getAgentSetting("paused", "false") === "true") {
      return { skipped: true, reason: "Agent is paused" };
    }
    const platform = await getAgentSetting("active_platform", "");
    if (!platform) return { skipped: true, reason: "No platform is connected" };
    const account = await getConnectedAccount(platform);
    if (!account) return { skipped: true, reason: `No ${platform} account is connected` };

    recordEvent(`Scheduler firing unattended competitor-spy & gap run (${platform})`, "info");
    const request = requestForAccount(platform, account);
    const responseState = { statusCode: 200, body: null };
    const response = {
      status(code) {
        responseState.statusCode = code;
        return this;
      },
      json(body) {
        responseState.body = body;
        return this;
      },
    };
    await runHandler(request, response);
    if (responseState.statusCode >= 400) {
      throw new Error(responseState.body?.error || `Scheduled run returned ${responseState.statusCode}`);
    }

    const nowIso = new Date().toISOString();
    const nextRun = computeNextRunAt(cadence, timeStr, true);
    await setAgentSetting("last_new_post_run_at", nowIso);
    await setAgentSetting("last_scheduled_run_at", nowIso);
    await setAgentSetting("next_new_post_run_at", nextRun);
    await setAgentSetting("next_scheduled_run_at", nextRun);

    return {
      skipped: false,
      runId: responseState.body?.trace?.id,
      action: responseState.body?.action || "NO_OPPORTUNITY",
      summary: responseState.body?.reason || "Scheduled gap-discovery run completed",
      nextScheduledRunAt: nextRun,
    };
  } catch (error) {
    const retryAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    await setAgentSetting("next_new_post_run_at", retryAt);
    await setAgentSetting("next_scheduled_run_at", retryAt);
    throw error;
  } finally {
    await releaseSchedulerLock(LOCK_KEY, ownerId);
  }
}

export function startAgentScheduler() {
  if (process.env.AGENT_SCHEDULER_ENABLED === "false") return () => {};
  const pollMs = Math.max(10000, Number(process.env.AGENT_SCHEDULER_POLL_MS || 30000));
  const run = () => {
    void runScheduledAgent().catch((error) => {
      console.error("Scheduled agent run failed:", error instanceof Error ? error.message : String(error));
    });
  };
  const startupTimer = setTimeout(run, 5000);
  startupTimer.unref();
  const interval = setInterval(run, pollMs);
  interval.unref();
  return () => {
    clearTimeout(startupTimer);
    clearInterval(interval);
  };
}
