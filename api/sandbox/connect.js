import { listSandboxDrafts, SANDBOX_BLOG_ID } from "../lib/sandbox.js";
import { saveConnectedAccount, setAgentSetting } from "../lib/post-history.js";
import { recordEvent } from "../lib/runtime-state.js";

export default async function handler(request, response) {
  if (request.method === "GET") {
    return response.status(200).json({
      connected: true,
      blog: { id: SANDBOX_BLOG_ID, name: "DBlogr Sandbox Blog", url: "https://sandbox.dblogr.local" },
      drafts: listSandboxDrafts(),
    });
  }
  if (request.method !== "POST") {
    return response.status(405).json({ error: "Method not allowed" });
  }
  await saveConnectedAccount("sandbox", { blogId: SANDBOX_BLOG_ID });
  await setAgentSetting("active_platform", "sandbox");
  await setAgentSetting("scheduler_enabled", "true");
  recordEvent("Connected Sandbox Blog (no OAuth required)", "success");
  return response.status(200).json({
    connected: true,
    blog: { id: SANDBOX_BLOG_ID, name: "DBlogr Sandbox Blog", url: "https://sandbox.dblogr.local" },
  });
}
