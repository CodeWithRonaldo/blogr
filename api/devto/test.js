import { testDevto } from "../lib/devto.js";
import { saveConnectedAccount, setAgentSetting } from "../lib/post-history.js";

export default async function handler(request, response) {
  if (request.method !== "POST") return response.status(405).json({ error: "Method not allowed" });
  const apiKey = request.body?.apiKey || process.env.DEV_TO_API_KEY;
  if (!apiKey) return response.status(400).json({ error: "A Dev.to API key is required" });
  try {
    const account = await testDevto(apiKey);
    await saveConnectedAccount("devto", { apiKey, username: account.username });
    await setAgentSetting("active_platform", "devto");
    await setAgentSetting("scheduler_enabled", "true");
    return response.status(200).json(account);
  } catch (error) {
    return response.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
}
