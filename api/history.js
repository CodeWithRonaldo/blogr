import { credentialSession } from "./lib/blogger.js";
import {
  devtoAccountId,
  listPostHistory,
  saveConnectedAccount,
  setAgentSetting,
} from "./lib/post-history.js";
import { SANDBOX_ACCOUNT_ID, SANDBOX_BLOG_ID } from "./lib/sandbox.js";

export default async function handler(request, response) {
  if (request.method !== "POST")
    return response.status(405).json({ error: "Method not allowed" });
  const platform = request.body?.platform;

  try {
    if (platform === "blogger") {
      const session = credentialSession(request);
      if (!session?.blogId) {
        return response
          .status(401)
          .json({ error: "Connect Blogger and select a blog first" });
      }
      await saveConnectedAccount("blogger", {
        credentials: session.credentials,
        blogId: session.blogId,
      });
      await setAgentSetting("active_platform", "blogger");
      await setAgentSetting("scheduler_enabled", "true");
      const history = await listPostHistory({
        platform: "blogger",
        accountId: session.blogId,
        blogId: session.blogId,
      });
      return response.status(200).json({ history });
    }

    if (platform === "devto") {
      const apiKey = request.body?.apiKey;
      if (!apiKey)
        return response.status(401).json({ error: "Connect Dev.to first" });
      await saveConnectedAccount("devto", { apiKey });
      await setAgentSetting("active_platform", "devto");
      await setAgentSetting("scheduler_enabled", "true");
      const history = await listPostHistory({
        platform: "devto",
        accountId: devtoAccountId(apiKey),
        blogId: "devto",
      });
      return response.status(200).json({ history });
    }

    if (platform === "sandbox") {
      const history = await listPostHistory({
        platform: "sandbox",
        accountId: SANDBOX_ACCOUNT_ID,
        blogId: SANDBOX_BLOG_ID,
      });
      return response.status(200).json({ history });
    }

    return response.status(400).json({ error: "Unsupported platform" });
  } catch (error) {
    return response.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
