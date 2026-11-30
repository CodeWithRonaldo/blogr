import { randomUUID } from "node:crypto";
import runHandler from "../run.js";
import { encryptCredentials } from "../lib/blogger.js";
import { computeNextRunAt } from "./settings.js";
import {
  getAgentSetting,
  getConnectedAccount,
  releaseSchedulerLock,
  setAgentSetting,
  tryAcquireSchedulerLock,
} from "../lib/post-history.js";

const LOCK_KEY = "daily-agent-run";

function requestForAccount(platform, account, mode = "maintenance") {
  const request = {
    method: "POST",
    headers: {},
    body: {
      platform,
      mode,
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
  throw new Error("No supported platform is selected for scheduled runs");
}

async function runMode(platform, account, mode) {
  const request = requestForAccount(platform, account, mode);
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
    throw new Error(responseState.body?.error || `Scheduled ${mode} run returned ${responseState.statusCode}`);
  }
  return responseState.body;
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

  const maintenanceCadence = await getAgentSetting("maintenance_cadence", "daily");
  const maintenanceTime = await getAgentSetting("maintenance_time", "08:00");
  const newPostCadence = await getAgentSetting("new_post_cadence", "weekly");
  const newPostTime = await getAgentSetting("new_post_time", "09:00");

  const nextMaintenanceAt = await getAgentSetting("next_maintenance_run_at", "");
  const nextNewPostAt = await getAgentSetting("next_new_post_run_at", "");

  const now = new Date();
  const nowMs = now.getTime();
  const maintenanceDue = maintenanceCadence !== "off" && isDue(nextMaintenanceAt, nowMs);
  const newPostDue = newPostCadence !== "off" && isDue(nextNewPostAt, nowMs);

  if (!maintenanceDue && !newPostDue) {
    const upcoming = [nextMaintenanceAt, nextNewPostAt].filter(Boolean).sort();
    return {
      skipped: true,
      reason: "No scheduled runs are due yet",
      nextScheduledRunAt: upcoming[0] || "",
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

    const results = [];
    let updatedMaintenanceNext = nextMaintenanceAt;
    let updatedNewPostNext = nextNewPostAt;

    if (maintenanceDue) {
      try {
        const body = await runMode(platform, account, "maintenance");
        updatedMaintenanceNext = computeNextRunAt(maintenanceCadence, maintenanceTime, true);
        await setAgentSetting("last_maintenance_run_at", new Date().toISOString());
        await setAgentSetting("next_maintenance_run_at", updatedMaintenanceNext);
        results.push({ mode: "maintenance", runId: body?.trace?.id, action: body?.action || "NO_ACTION" });
      } catch (err) {
        updatedMaintenanceNext = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        await setAgentSetting("next_maintenance_run_at", updatedMaintenanceNext);
        throw err;
      }
    }

    if (newPostDue) {
      try {
        const body = await runMode(platform, account, "new-post");
        updatedNewPostNext = computeNextRunAt(newPostCadence, newPostTime, true);
        await setAgentSetting("last_new_post_run_at", new Date().toISOString());
        await setAgentSetting("next_new_post_run_at", updatedNewPostNext);
        results.push({ mode: "new-post", runId: body?.trace?.id, action: body?.action || "NO_OPPORTUNITY" });
      } catch (err) {
        updatedNewPostNext = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        await setAgentSetting("next_new_post_run_at", updatedNewPostNext);
        throw err;
      }
    }

    const upcoming = [
      maintenanceCadence !== "off" ? updatedMaintenanceNext : "",
      newPostCadence !== "off" ? updatedNewPostNext : "",
    ].filter(Boolean).sort();
    const nextScheduledRunAt = upcoming[0] || "";
    await setAgentSetting("last_scheduled_run_at", new Date().toISOString());
    await setAgentSetting("next_scheduled_run_at", nextScheduledRunAt);

    return {
      skipped: false,
      runs: results,
      runId: results[0]?.runId,
      action: results[0]?.action || "NO_ACTION",
      nextScheduledRunAt,
    };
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
