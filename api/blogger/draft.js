import { credentialSession, getBloggerClient } from "../lib/blogger.js";
import { recordDraftCreated } from "../lib/post-history.js";

export default async function handler(request, response) {
  if (request.method !== "POST") return response.status(405).json({ error: "Method not allowed" });
  if (process.env.KILL_SWITCH === "true") return response.status(403).json({ error: "Kill switch is active" });
  const { title, content, labels, sourcePostId } = request.body?.draft ?? {};
  if (!title || !content) return response.status(400).json({ error: "A complete draft is required" });
  try {
    const session = credentialSession(request);
    if (!session?.blogId) throw new Error("Choose a Blogger blog first");
    const blogger = await getBloggerClient(request);
    const created = await blogger.posts.insert({
      blogId: session.blogId,
      isDraft: true,
      requestBody: {
        title,
        content,
        labels: Array.isArray(labels) ? labels.slice(0, 20) : [],
      },
    });
    if (sourcePostId && created.data.id) {
      await recordDraftCreated({
        platform: "blogger",
        accountId: session.blogId,
        blogId: session.blogId,
        postId: sourcePostId,
        draftId: created.data.id,
      });
    }
    return response.status(201).json({
      id: created.data.id,
      url: created.data.url,
    });
  } catch (error) {
    return response.status(502).json({ error: error instanceof Error ? error.message : String(error) });
  }
}
