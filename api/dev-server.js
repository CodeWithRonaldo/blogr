import "dotenv/config";
import express from "express";
import runHandler from "./run.js";
import testHandler from "./devto/test.js";
import draftHandler from "./devto/draft.js";
import bloggerAuthHandler from "./blogger/auth.js";
import bloggerCallbackHandler from "./blogger/callback.js";
import bloggerStatusHandler from "./blogger/status.js";
import bloggerDraftHandler from "./blogger/draft.js";
import agentStatusHandler from "./agent/status.js";
import agentPauseHandler from "./agent/pause.js";
import agentRunsHandler from "./agent/runs.js";
import agentSettingsHandler from "./agent/settings.js";
import sandboxConnectHandler from "./sandbox/connect.js";
import sandboxDraftHandler from "./sandbox/draft.js";
import historyHandler from "./history.js";
import cronHandler from "./agent/cron.js";
import { startAgentScheduler } from "./agent/scheduler.js";

const app = express();
app.use(express.json({ limit: "2mb" }));

app.all("/api/run", (request, response) => runHandler(request, response));
app.all("/api/devto/test", (request, response) =>
  testHandler(request, response),
);
app.all("/api/devto/draft", (request, response) =>
  draftHandler(request, response),
);
app.get("/api/blogger/auth", (request, response) =>
  bloggerAuthHandler(request, response),
);
app.get("/api/blogger/callback", (request, response) =>
  bloggerCallbackHandler(request, response),
);
app.get("/api/blogger/status", (request, response) =>
  bloggerStatusHandler(request, response),
);
app.delete("/api/blogger/status", (request, response) =>
  bloggerStatusHandler(request, response),
);
app.post("/api/blogger/status", (request, response) =>
  bloggerStatusHandler(request, response),
);
app.post("/api/blogger/draft", (request, response) =>
  bloggerDraftHandler(request, response),
);
app.get("/api/agent/status", (request, response) =>
  agentStatusHandler(request, response),
);
app.post("/api/agent/pause", (request, response) =>
  agentPauseHandler(request, response),
);
app.delete("/api/agent/pause", (request, response) =>
  agentPauseHandler(request, response),
);
app.post("/api/agent/runs", (request, response) =>
  agentRunsHandler(request, response),
);
app.all("/api/agent/settings", (request, response) =>
  agentSettingsHandler(request, response),
);
app.all("/api/sandbox/connect", (request, response) =>
  sandboxConnectHandler(request, response),
);
app.post("/api/sandbox/draft", (request, response) =>
  sandboxDraftHandler(request, response),
);
app.post("/api/history", (request, response) =>
  historyHandler(request, response),
);
app.get("/api/agent/cron", (request, response) =>
  cronHandler(request, response),
);

const port = 8788;
app.listen(port, "127.0.0.1", () => {
  const appUrl = process.env.APP_URL || "http://127.0.0.1:5173";
  console.log(`\n\x1b[36m\x1b[1m┌──────────────────────────────────────────────────────────┐\x1b[0m`);
  console.log(`\x1b[36m\x1b[1m│  DBlogr Autonomous Agent · API & Scheduler Running       │\x1b[0m`);
  console.log(`\x1b[36m\x1b[1m└──────────────────────────────────────────────────────────┘\x1b[0m`);
  console.log(`  \x1b[2mAPI:\x1b[0m       http://127.0.0.1:${port}`);
  console.log(`  \x1b[2mDashboard:\x1b[0m ${appUrl}/dashboard\n`);
  startAgentScheduler();
});
