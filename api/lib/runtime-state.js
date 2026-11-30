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
  recordEvent(
    paused ? "Agent paused" : "Agent resumed",
    paused ? "warning" : "success",
  );
  return getRuntimeState();
}

export function startRun(runId, controller) {
  activeController = controller;
  activeRun = {
    id: runId,
    startedAt: new Date().toISOString(),
    step: "Starting",
  };
  recordEvent(`Agent run started (${runId.slice(0, 8)})`, "info");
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
  if (activeRun)
    recordEvent(
      `Kill switch triggered: ${reason} (aborted run ${activeRun.id.slice(0, 8)})`,
      "warning",
    );
}

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  blue: "\x1b[34m",
};

export function recordEvent(message, type = "info", detail = "") {
  const timestamp = new Date().toISOString();
  recentEvents.push({
    id: crypto.randomUUID(),
    message,
    type,
    timestamp,
  });
  if (recentEvents.length > 100) recentEvents.shift();
  const time = timestamp.slice(11, 19);
  const badge = type === "error"
    ? `${ANSI.red}${ANSI.bold}ERR ${ANSI.reset}`
    : type === "warning"
      ? `${ANSI.yellow}${ANSI.bold}STOP${ANSI.reset}`
      : type === "success"
        ? `${ANSI.green}${ANSI.bold}DONE${ANSI.reset}`
        : `${ANSI.blue}${ANSI.bold}INFO${ANSI.reset}`;
  console.log(`${ANSI.dim}[${time}Z]${ANSI.reset} ${ANSI.cyan}${ANSI.bold}DBlogr${ANSI.reset} ${badge} ${message}`);
  if (detail) {
    console.log(`${ANSI.dim}           │ ${detail}${ANSI.reset}`);
  }
}
