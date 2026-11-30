import { getRuntimeState } from "../lib/runtime-state.js";
import { getAgentSetting } from "../lib/post-history.js";

export default async function handler(request, response) {
  if (request.method !== "GET") return response.status(405).json({ error: "Method not allowed" });
  const state = getRuntimeState();
  const persistentPaused = await getAgentSetting("paused", "false") === "true";
  const schedulerEnabled = await getAgentSetting("scheduler_enabled", "false") === "true"
    && process.env.AGENT_SCHEDULER_ENABLED !== "false";
  return response.status(200).json({
    ...state,
    paused: process.env.KILL_SWITCH === "true" || state.paused || persistentPaused,
    schedulerEnabled,
    nextScheduledRunAt: await getAgentSetting("next_scheduled_run_at", ""),
    nextMaintenanceRunAt: await getAgentSetting("next_maintenance_run_at", ""),
    nextNewPostRunAt: await getAgentSetting("next_new_post_run_at", ""),
    maintenanceCadence: await getAgentSetting("maintenance_cadence", "daily"),
    maintenanceTime: await getAgentSetting("maintenance_time", "08:00"),
    newPostCadence: await getAgentSetting("new_post_cadence", "weekly"),
    newPostTime: await getAgentSetting("new_post_time", "09:00"),
    allowMultipleRunsPerDay: process.env.ALLOW_MULTIPLE_RUNS_PER_DAY === "true",
    blogNiche: await getAgentSetting("blog_niche", ""),
    competitorDomains: await getAgentSetting("competitor_domains", ""),
  });
}
