import { getAgentSetting, setAgentSetting } from "../lib/post-history.js";

const VALID_MAINTENANCE = new Set(["daily", "weekly", "biweekly", "monthly", "off"]);
const VALID_NEW_POST = new Set(["daily", "3x_weekly", "weekly", "biweekly", "monthly", "off"]);

export function cadenceDays(cadence) {
  switch (cadence) {
    case "daily": return 1;
    case "3x_weekly": return 2;
    case "weekly": return 7;
    case "biweekly": return 14;
    case "monthly": return 30;
    default: return 0;
  }
}

export function normalizeTime(value, fallback = "08:00") {
  if (typeof value !== "string") return fallback;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function computeNextRunAt(cadence, timeStr, afterCompletion = false, now = new Date()) {
  const days = cadenceDays(cadence);
  if (!days) return "";
  const [hh, mm] = normalizeTime(timeStr).split(":").map(Number);
  const candidate = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    hh,
    mm,
    0,
    0,
  ));
  if (afterCompletion || candidate.getTime() <= now.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + days);
  }
  return candidate.toISOString();
}

function normalizeCompetitors(input) {
  const raw = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/[,\n]+/)
      : [];
  const domains = raw
    .map((entry) => String(entry).trim().toLowerCase())
    .filter(Boolean)
    .map((entry) => {
      try {
        const url = new URL(entry.includes("://") ? entry : `https://${entry}`);
        return url.hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    })
    .filter((host) => host.includes("."));
  return [...new Set(domains)].slice(0, 3);
}

export default async function handler(request, response) {
  if (request.method === "GET") {
    return response.status(200).json({
      blogNiche: await getAgentSetting("blog_niche", ""),
      competitorDomains: await getAgentSetting("competitor_domains", ""),
      maintenanceCadence: await getAgentSetting("maintenance_cadence", "daily"),
      maintenanceTime: await getAgentSetting("maintenance_time", "08:00"),
      newPostCadence: await getAgentSetting("new_post_cadence", "weekly"),
      newPostTime: await getAgentSetting("new_post_time", "09:00"),
    });
  }
  if (request.method !== "POST") {
    return response.status(405).json({ error: "Method not allowed" });
  }

  const blogNiche = typeof request.body?.blogNiche === "string"
    ? request.body.blogNiche.trim().slice(0, 240)
    : await getAgentSetting("blog_niche", "");
  const competitorDomains = request.body?.competitorDomains !== undefined
    ? normalizeCompetitors(request.body.competitorDomains).join(", ")
    : await getAgentSetting("competitor_domains", "");

  const maintenanceCadence = VALID_MAINTENANCE.has(request.body?.maintenanceCadence)
    ? request.body.maintenanceCadence
    : await getAgentSetting("maintenance_cadence", "daily");
  const maintenanceTime = request.body?.maintenanceTime !== undefined
    ? normalizeTime(request.body.maintenanceTime, "08:00")
    : await getAgentSetting("maintenance_time", "08:00");

  const newPostCadence = VALID_NEW_POST.has(request.body?.newPostCadence)
    ? request.body.newPostCadence
    : await getAgentSetting("new_post_cadence", "weekly");
  const newPostTime = request.body?.newPostTime !== undefined
    ? normalizeTime(request.body.newPostTime, "09:00")
    : await getAgentSetting("new_post_time", "09:00");

  const nextMaintenanceRunAt = computeNextRunAt(maintenanceCadence, maintenanceTime, false);
  const nextNewPostRunAt = computeNextRunAt(newPostCadence, newPostTime, false);
  const upcoming = [nextMaintenanceRunAt, nextNewPostRunAt].filter(Boolean).sort();

  await setAgentSetting("blog_niche", blogNiche);
  await setAgentSetting("competitor_domains", competitorDomains);
  await setAgentSetting("maintenance_cadence", maintenanceCadence);
  await setAgentSetting("maintenance_time", maintenanceTime);
  await setAgentSetting("new_post_cadence", newPostCadence);
  await setAgentSetting("new_post_time", newPostTime);
  await setAgentSetting("next_maintenance_run_at", nextMaintenanceRunAt);
  await setAgentSetting("next_new_post_run_at", nextNewPostRunAt);
  await setAgentSetting("next_scheduled_run_at", upcoming[0] || "");

  return response.status(200).json({
    blogNiche,
    competitorDomains,
    maintenanceCadence,
    maintenanceTime,
    newPostCadence,
    newPostTime,
    nextMaintenanceRunAt,
    nextNewPostRunAt,
  });
}
