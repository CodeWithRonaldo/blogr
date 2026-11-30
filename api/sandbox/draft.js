import { saveSandboxDraft, SANDBOX_ACCOUNT_ID, SANDBOX_BLOG_ID } from "../lib/sandbox.js";
import { recordDraftCreated } from "../lib/post-history.js";
import { getRuntimeState, recordEvent } from "../lib/runtime-state.js";

export default async function handler(request, response) {
  if (request.method !== "POST") return response.status(405).json({ error: "Method not allowed" });
  if (process.env.KILL_SWITCH === "true" || getRuntimeState().paused) {
    return response.status(403).json({ error: "Kill switch is active or agent is paused" });
  }
  const draft = request.body?.draft;
  if (!draft?.title) return response.status(400).json({ error: "Draft title is required" });
  const saved = saveSandboxDraft(draft);
  if (request.body?.sourcePostId) {
    await recordDraftCreated({
      platform: "sandbox",
      accountId: SANDBOX_ACCOUNT_ID,
      blogId: SANDBOX_BLOG_ID,
      postId: String(request.body.sourcePostId),
      draftId: saved.id,
    });
  }
  recordEvent(`Saved unpublished sandbox draft: ${saved.title} (${saved.id})`, "success");
  return response.status(200).json(saved);
}
