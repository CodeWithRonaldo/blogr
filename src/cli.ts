import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "./config.ts";
import { RunStore } from "./state.ts";
import { BloggerProvider } from "./blogger.ts";
import { analyzePost, postHash, stripHtml } from "./analyzer.ts";
import { TregResearch } from "./research.ts";
import { LlmProvider } from "./llm.ts";
import { similarityRatio } from "./similarity.ts";
import type { BloggerPost, DraftResult } from "./types.ts";
import { fetchPublicPost } from "./public-post.ts";
import { createUniversalDraft, saveUniversalDraft } from "./export.ts";

function usage(): void {
  console.log(`DBlogr

Commands:
  gapilot status
  gapilot login
  gapilot run [--dry-run]
  gapilot draft-url <public-blog-post-url>
  gapilot draft-url <url> --format json|html|markdown
  gapilot recent
`);
}

function requireConfig(): {
  store: RunStore;
  blogger: BloggerProvider;
} {
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required");
  }
  if (!config.BLOGGER_BLOG_ID) {
    throw new Error("BLOGGER_BLOG_ID is required");
  }
  const store = new RunStore(config.DATA_DIR);
  const blogger = new BloggerProvider(
    config.BLOGGER_BLOG_ID,
    config.GOOGLE_CLIENT_ID,
    config.GOOGLE_CLIENT_SECRET,
    config.GOOGLE_REDIRECT_URI,
    store.loadOAuth("google"),
  );
  return { store, blogger };
}

function pickPost(posts: BloggerPost[], store: RunStore): BloggerPost | undefined {
  return posts.find((post) => !store.wasAssessedToday(post.id));
}

async function draftFromUrl(url: string, format: "terminal" | "json" | "html" | "markdown"): Promise<void> {
  if (config.KILL_SWITCH === "true") {
    console.log("Kill switch is active. No actions were performed.");
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error("Provide a valid public HTTP or HTTPS post URL");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("Post URL must use HTTP or HTTPS");
  }

  const post = await fetchPublicPost(parsedUrl.toString());
  const check = analyzePost(post);
  console.log(`\nPost: ${post.title}`);
  console.log(`Source: ${post.url}`);
  console.log(`Readiness: ${check.readiness} (${check.score}/100)`);
  for (const reason of check.reasons) console.log(`- ${reason}`);
  if (check.readiness === "READY") {
    console.log("No update needed. Existing images and content remain unchanged.");
    return;
  }

  if (!config.TREG_TOKEN) {
    throw new Error("Set TREG_TOKEN in .env to research and generate an updated draft");
  }
  if (!config.GROQ_API_KEY && !config.GEMINI_API_KEY && !config.GEMINI_API_KEY_2) {
    throw new Error("Set GROQ_API_KEY or GEMINI_API_KEY in .env to generate a draft");
  }

  const research = new TregResearch(config.TREG_TOKEN, config.TREG_ENDPOINT);
  const sources = await research.search(
    `${post.title} latest information facts sources ${new Date().getUTCFullYear()}`,
  );

  const llm = new LlmProvider(
    config.GROQ_API_KEY,
    config.GROQ_MODEL,
    [config.GEMINI_API_KEY, config.GEMINI_API_KEY_2].filter(
      (key): key is string => Boolean(key),
    ),
    config.GEMINI_MODEL,
  );
  const draft = await llm.createDraft(post, sources);

  if (!draft.title.trim() || stripHtml(draft.content).split(/\s+/).length < 300) {
    throw new Error("Generated draft is incomplete");
  }
  const sourceSimilarity = sources.reduce(
    (maximum, source) => Math.max(maximum, similarityRatio(
      draft.content,
      `<p>${source.summary}</p>`,
    )),
    0,
  );
  const originalSimilarity = similarityRatio(post.content, draft.content);
  if (sourceSimilarity > 0.18 || originalSimilarity > 0.35) {
    throw new Error(
      `Draft blocked by originality checks (source=${sourceSimilarity.toFixed(3)}, original=${originalSimilarity.toFixed(3)})`,
    );
  }

  const universal = createUniversalDraft(post, draft);
  const saved = saveUniversalDraft(config.DATA_DIR, universal);
  saveDraftReport(post, draft);
  if (format === "json") {
    console.log(`\n=== UNIVERSAL DRAFT JSON ===\n${JSON.stringify(universal, null, 2)}`);
  } else if (format === "html") {
    console.log(`\n=== UPDATED DRAFT HTML ===\n${draft.content}`);
  } else if (format === "markdown") {
    console.log(`\n=== UPDATED DRAFT MARKDOWN ===\n${universal.markdown}`);
  } else {
    console.log("\n=== UPDATED DRAFT TITLE ===");
    console.log(draft.title);
    console.log("\n=== UPDATED DRAFT HTML ===");
    console.log(draft.content);
  }
  console.log("\n=== DRAFT LABELS ===");
  console.log(draft.labels.join(", "));
  console.log("\n=== IMAGE PLAN ===");
  if (!draft.images.length) {
    console.log("No image plan generated.");
  } else {
    for (const [index, image] of draft.images.entries()) {
      console.log(`${index + 1}. [${image.placement}] ${image.brief}`);
      console.log(`   Alt: ${image.alt}`);
      console.log(`   Caption: ${image.caption}`);
      console.log(`   License status: ${image.licenseStatus}`);
    }
  }
  console.log("\n=== ORIGINALITY REPORT ===");
  console.log(`Source similarity: ${sourceSimilarity.toFixed(3)}`);
  console.log(`Original-post similarity: ${originalSimilarity.toFixed(3)}`);
  console.log(`Research sources: ${sources.length}`);
  console.log(`Exported: ${saved.json}`);
  console.log(`HTML: ${saved.html}`);
  console.log(`Markdown: ${saved.markdown}`);
  console.log("\nNo Blogger account was accessed and no draft was published.");
}

function saveDraftReport(post: BloggerPost, draft: DraftResult): void {
  const dir = resolve(config.DATA_DIR, "drafts");
  mkdirSync(dir, { recursive: true });
  const safeTitle = post.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const path = resolve(dir, `${post.id}-${safeTitle}.html`);
  writeFileSync(path, draft.content);
}

async function runOnce(dryRun: boolean): Promise<void> {
  if (config.KILL_SWITCH === "true") {
    console.log("Kill switch is active. No actions were performed.");
    return;
  }

  const { store, blogger } = requireConfig();
  try {
    const posts = await blogger.listPosts();
    if (!posts.length) {
      console.log("No live Blogger posts found.");
      return;
    }
    const post = pickPost(posts, store);
    if (!post) {
      console.log("No unassessed posts remain for today.");
      return;
    }

    const check = analyzePost(post);
    const hash = postHash(post);
    store.recordAssessment(post, hash, check);
    console.log(`\nPost: ${post.title}`);
    console.log(`Readiness: ${check.readiness} (${check.score}/100)`);
    for (const reason of check.reasons) console.log(`- ${reason}`);

    if (check.readiness === "READY") {
      store.recordRun(post.id, "NO_ACTION", { readiness: check });
      console.log("No update needed.");
      return;
    }

    if (!config.TREG_TOKEN || !config.TREG_ENDPOINT) {
      store.recordRun(post.id, "BLOCKED", { reason: "TREG_TOKEN and TREG_ENDPOINT are required" });
      throw new Error("TREG_TOKEN and TREG_ENDPOINT are required for an update");
    }

    const research = new TregResearch(config.TREG_TOKEN, config.TREG_ENDPOINT);
    const sources = await research.search(
      `${post.title} latest information facts sources ${new Date().getUTCFullYear()}`,
    );

    const llm = new LlmProvider(
      config.GROQ_API_KEY,
      config.GROQ_MODEL,
      [config.GEMINI_API_KEY, config.GEMINI_API_KEY_2].filter(
        (key): key is string => Boolean(key),
      ),
      config.GEMINI_MODEL,
    );
    const draft = await llm.createDraft(post, sources);

    if (!draft.title.trim() || stripHtml(draft.content).split(/\s+/).length < 300) {
      throw new Error("Generated draft is incomplete");
    }
    saveDraftReport(post, draft);
    const sourceSimilarity = sources.reduce(
      (maximum, source) => Math.max(maximum, similarityRatio(
        draft.content,
        `<p>${source.summary}</p>`,
      )),
      0,
    );
    const originalSimilarity = similarityRatio(post.content, draft.content);
    if (sourceSimilarity > 0.18 || originalSimilarity > 0.35) {
      store.recordRun(post.id, "BLOCKED", {
        reason: "Similarity threshold exceeded",
        sourceSimilarity,
        originalSimilarity,
      });
      throw new Error("Draft blocked by originality checks");
    }

    if (dryRun) {
      console.log("\nDry run: draft generation succeeded; Blogger was not changed.");
      store.recordRun(post.id, "DRY_RUN", {
        readiness: check,
        sourceCount: sources.length,
        sourceSimilarity,
        originalSimilarity,
        draft,
      });
      return;
    }

    if (config.APPROVAL_REQUIRED === "true") {
      console.log("Approval is required. Set APPROVAL_REQUIRED=false to create the draft.");
      store.recordRun(post.id, "BLOCKED", { reason: "Human approval required" });
      return;
    }

    const draftId = await blogger.createDraft(
      post,
      draft.title,
      draft.content,
      draft.labels,
    );
    store.recordDraft(post.id, draftId);
    store.recordRun(post.id, "DRAFT_CREATED", {
      readiness: check,
      draftId,
      sourceCount: sources.length,
      sourceSimilarity,
      originalSimilarity,
    });
    console.log(`\nCreated Blogger draft: ${draftId}`);
  } finally {
    store.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === "help" || command === "--help") {
    usage();
    return;
  }

  if (command === "status") {
    console.log(`Blog ID: ${config.BLOGGER_BLOG_ID ?? "(not set)"}`);
    console.log(`Kill switch: ${config.KILL_SWITCH}`);
    console.log(`Approval required: ${config.APPROVAL_REQUIRED}`);
    return;
  }

  if (command === "login") {
    const { store, blogger } = requireConfig();
    try {
      await blogger.login(store);
      console.log("Authorization saved.");
    } finally {
      store.close();
    }
    return;
  }

  if (command === "run") {
    await runOnce(args.includes("--dry-run"));
    return;
  }

  if (command === "draft-url") {
    const url = args[1];
    if (!url) throw new Error("Usage: gapilot draft-url <public-blog-post-url>");
    const formatIndex = args.indexOf("--format");
    const requestedFormat = formatIndex >= 0 ? args[formatIndex + 1] : "terminal";
    if (!["terminal", "json", "html", "markdown"].includes(requestedFormat ?? "")) {
      throw new Error("Format must be terminal, json, html, or markdown");
    }
    await draftFromUrl(url, requestedFormat as "terminal" | "json" | "html" | "markdown");
    return;
  }

  if (command === "recent") {
    const store = new RunStore(config.DATA_DIR);
    try {
      console.log(JSON.stringify(store.listRecent(), null, 2));
    } finally {
      store.close();
    }
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Error: ${message}`);
  process.exitCode = 1;
});
