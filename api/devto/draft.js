import { createDevtoDraft } from "../lib/devto.js";
import { devtoAccountId, recordDraftCreated } from "../lib/post-history.js";

export default async function handler(request, response) {
  if (request.method !== "POST") return response.status(405).json({ error: "Method not allowed" });
  if (process.env.KILL_SWITCH === "true") return response.status(403).json({ error: "Kill switch is active" });
  const apiKey = request.body?.apiKey || process.env.DEV_TO_API_KEY;
  if (!apiKey) return response.status(400).json({ error: "A Dev.to API key is required" });
  if (!request.body?.draft?.title || !request.body?.draft?.markdown) {
    return response.status(400).json({ error: "A complete draft is required" });
  }
  try {
    const article = await createDevtoDraft(apiKey, request.body.draft);
    if (request.body.sourcePostId && article.id) {
      await recordDraftCreated({
        platform: "devto",
        accountId: devtoAccountId(apiKey),
        blogId: "devto",
        postId: String(request.body.sourcePostId),
        draftId: String(article.id),
      });
    }
    return response.status(201).json({ id: article.id, url: article.url });
  } catch (error) {
    return response.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
}
