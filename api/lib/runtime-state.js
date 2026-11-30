let paused = process.env.KILL_SWITCH === "true";
let activeRun = null;
let activeController = null;
const recentEvents = [];

export function getRuntimeState() {
  return {
    paused,
    activeRun,
    recentEvents: recentEvents.slice(-20).reverse(),
  };
}

export function setPaused(nextPaused) {
  paused = Boolean(nextPaused);
  if (paused) {
    abortActiveRun();
    activeRun = null;
  }
  recordEvent(paused ? "Agent paused" : "Agent resumed", paused ? "warning" : "success");
  return getRuntimeState();
}

export function startRun(runId, controller) {
  activeController = controller;
  activeRun = { id: runId, startedAt: new Date().toISOString(), step: "Starting" };
  recordEvent("Agent run started", "info");
  return activeRun;
}

export function updateRunStep(step) {
  if (activeRun) activeRun.step = step;
  recordEvent(step, "info");
}

export function finishRun(result) {
  activeRun = null;
  activeController = null;
  recordEvent(result || "Agent run completed", "success");
}

export function failRun(error) {
  activeRun = null;
  activeController = null;
  recordEvent(error || "Agent run failed", "error");
}

export function abortActiveRun(reason = "Agent paused") {
  activeController?.abort(new Error(reason));
  if (activeRun) recordEvent(reason, "warning");
}

export function recordEvent(message, type = "info") {
  recentEvents.push({
    id: crypto.randomUUID(),
    message,
    type,
    timestamp: new Date().toISOString(),
  });
  if (recentEvents.length > 100) recentEvents.shift();
}
