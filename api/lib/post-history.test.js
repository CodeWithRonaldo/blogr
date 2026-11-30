import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  closePostHistory,
  listResearchIdeas,
  recordResearchIdea,
  recordPostAssessment,
  selectNextPost,
} from "./post-history.js";

test("post history rotates through posts, skips today's work, and rechecks changed content", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "gapilot-history-"));
  const original = {
    dataDir: process.env.DATA_DIR,
    postgresUrl: process.env.POSTGRES_URL,
    databaseUrl: process.env.DATABASE_URL,
  };
  process.env.DATA_DIR = dataDir;
  delete process.env.POSTGRES_URL;
  delete process.env.DATABASE_URL;

  const posts = [
    { id: "post-a", title: "Post A", content: "Body A" },
    { id: "post-b", title: "Post B", content: "Body B" },
  ];
  const context = {
    platform: "blogger",
    accountId: "blog-123",
    blogId: "blog-123",
  };

  try {
    assert.equal((await selectNextPost({ ...context, posts }))?.id, "post-a");
    await recordPostAssessment({
      ...context,
      post: posts[0],
      readiness: "READY",
      action: "NO_ACTION",
      runId: "run-a",
    });

    assert.equal((await selectNextPost({ ...context, posts }))?.id, "post-b");
    await recordPostAssessment({
      ...context,
      post: posts[1],
      readiness: "READY",
      action: "NO_ACTION",
      runId: "run-b",
    });

    assert.equal(await selectNextPost({ ...context, posts }), undefined);
    assert.equal((await selectNextPost({
      ...context,
      posts,
      allowRepeatedRuns: true,
    }))?.id, "post-a");

    const changedPosts = [{ ...posts[0], content: "Updated body A" }, posts[1]];
    assert.equal((await selectNextPost({ ...context, posts: changedPosts }))?.id, "post-a");

    await recordResearchIdea({
      ...context,
      title: "A new research-backed topic",
      runId: "run-new-post",
    });
    assert.deepEqual(
      (await listResearchIdeas(context)).map((idea) => idea.title),
      ["A new research-backed topic"],
    );
  } finally {
    await closePostHistory();
    if (original.dataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = original.dataDir;
    if (original.postgresUrl === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = original.postgresUrl;
    if (original.databaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original.databaseUrl;
    rmSync(dataDir, { recursive: true, force: true });
  }
});
