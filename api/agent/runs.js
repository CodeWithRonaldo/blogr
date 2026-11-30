import { credentialSession } from "../lib/blogger.js";
import { devtoAccountId, listAgentRuns } from "../lib/post-history.js";
import { SANDBOX_ACCOUNT_ID } from "../lib/sandbox.js";

export default async function handler(request, response) {
  if (request.method !== "POST")
    return response.status(405).json({ error: "Method not allowed" });
  const platform = request.body?.platform;
  try {
    let accountId;
    if (platform === "blogger") {
      const session = credentialSession(request);
      if (!session?.blogId)
        return response
          .status(401)
          .json({ error: "Connect Blogger and select a blog first" });
      accountId = session.blogId;
    } else if (platform === "devto") {
      const apiKey = request.body?.apiKey;
      if (!apiKey)
        return response.status(401).json({ error: "Connect Dev.to first" });
      accountId = devtoAccountId(apiKey);
    } else if (platform === "sandbox") {
      accountId = SANDBOX_ACCOUNT_ID;
    } else {
      return response.status(400).json({ error: "Unsupported platform" });
    }

    const runs = await listAgentRuns({ platform, accountId, limit: 20 });
    return response.status(200).json({ runs });
  } catch (error) {
    return response.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
