import { getRuntimeState, setPaused } from "../lib/runtime-state.js";
import { credentialSession } from "../lib/blogger.js";
import {
  devtoAccountId,
  getAgentSetting,
  getConnectedAccount,
  setAgentSetting,
} from "../lib/post-history.js";

export default async function handler(request, response) {
  if (!["POST", "DELETE"].includes(request.method)) {
    return response.status(405).json({ error: "Method not allowed" });
  }
  const platform = request.body?.platform;
  if (platform === "blogger") {
    const session = credentialSession(request);
    const stored = await getConnectedAccount("blogger");
    if (!session?.blogId || stored?.blogId !== session.blogId) {
      return response
        .status(401)
        .json({ error: "Connect Blogger and select a blog first" });
    }
  } else if (platform === "devto") {
    const apiKey = request.body?.apiKey;
    const stored = await getConnectedAccount("devto");
    if (
      !apiKey ||
      !stored?.apiKey ||
      devtoAccountId(apiKey) !== devtoAccountId(stored.apiKey)
    ) {
      return response.status(401).json({ error: "Connect Dev.to first" });
    }
  } else if (platform === "sandbox") {
    const stored = await getConnectedAccount("sandbox");
    if (!stored) {
      return response.status(401).json({ error: "Connect Sandbox Blog first" });
    }
  } else {
    return response
      .status(400)
      .json({ error: "A connected platform is required" });
  }
  const paused = request.method === "POST";
  await setAgentSetting("paused", paused);
  setPaused(paused);
  const persistentPaused =
    (await getAgentSetting("paused", "false")) === "true";
  return response.status(200).json({
    ...getRuntimeState(),
    paused: persistentPaused,
  });
}
