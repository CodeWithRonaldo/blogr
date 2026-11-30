import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import handler from "../run.js";
import {
  closePostHistory,
  devtoAccountId,
  listResearchIdeas,
} from "./post-history.js";

test("new post workflow researches with Treg, makes one grounded writing call, and remembers the idea", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "gapilot-new-post-"));
  const env = {
    DATA_DIR: process.env.DATA_DIR,
    POSTGRES_URL: process.env.POSTGRES_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    TREG_TOKEN: process.env.TREG_TOKEN,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    KILL_SWITCH: process.env.KILL_SWITCH,
  };
  const originalFetch = globalThis.fetch;
  const sources = [
    { title: "Research A", url: "https://research-a.example/article", summary: "Supported evidence about the topic and practical considerations for readers." },
    { title: "Research B", url: "https://research-b.example/article", summary: "Independent findings about the topic and how it affects the audience." },
    { title: "Research C", url: "https://research-c.example/article", summary: "Additional context and evidence relevant to the proposed article." },
  ];
  const paragraphs = sources.map((source) => (
    `${Array.from({ length: 105 }, (_, index) => `supported${index}`).join(" ")} [Research source](${source.url})`
  ));
  let tregCalls = 0;
  let groqCalls = 0;
  let writingPrompt = "";
  let includeUntrustedCitation = false;
  let insufficientResearch = false;

  process.env.DATA_DIR = dataDir;
  delete process.env.POSTGRES_URL;
  delete process.env.DATABASE_URL;
  process.env.TREG_TOKEN = "test-treg-token";
  process.env.GROQ_API_KEY = "test-groq-key";
  delete process.env.KILL_SWITCH;

  globalThis.fetch = async (input, options = {}) => {
    const url = String(input);
    if (url.startsWith("https://dev.to/api/articles/me")) {
      return new Response(JSON.stringify([{
        id: 17,
        title: "Existing blog topic",
        body_markdown: "An existing article",
        url: "https://my-blog.example/existing",
      }]), { status: 200 });
    }
    if (url.endsWith("/call/treg.web.search")) {
      tregCalls += 1;
      const results = insufficientResearch
        ? sources.slice(0, 2)
        : tregCalls % 2 === 1
          ? sources.slice(0, 2)
          : sources.slice(1);
      return new Response(JSON.stringify({ results }), { status: 200 });
    }
    if (url === "https://api.groq.com/openai/v1/chat/completions") {
      groqCalls += 1;
      const body = JSON.parse(options.body);
      writingPrompt = body.messages[1].content;
      return new Response(JSON.stringify({
        choices: [{
          message: {
            content: JSON.stringify({
              topic: "A distinct research topic",
              opportunity: "The Treg results support a topic not covered by the existing title.",
              title: groqCalls === 1 ? "A new evidence-backed guide" : "Another evidence-backed guide",
              summary: "A research-grounded guide.",
              tags: ["research"],
              markdown: includeUntrustedCitation
                ? paragraphs.join("\n\n").replace(sources[0].url, "https://not-returned-by-treg.example/article")
                : paragraphs.join("\n\n"),
            }),
          },
        }],
      }), { status: 200 });
    }
    throw new Error(`Unexpected external request: ${url}`);
  };

  try {
    let statusCode = 0;
    let responseBody;
    const response = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        responseBody = body;
        return this;
      },
    };

    await handler({
      method: "POST",
      body: {
        platform: "devto",
        mode: "new-post",
        researchFocus: "Evidence-based topic",
        apiKey: "test-devto-key",
      },
    }, response);

    assert.equal(statusCode, 200, JSON.stringify(responseBody));
    assert.equal(responseBody.action, "NEW_POST_DRAFT");
    assert.equal(responseBody.sources.length, 3);
    assert.equal(tregCalls, 2);
    assert.equal(groqCalls, 1);
    assert.match(writingPrompt, /TREG SOURCES/);
    assert.match(writingPrompt, /Independent findings about the topic/);
    assert.match(writingPrompt, /Existing blog topic/);
    assert.match(responseBody.draft.html, /<a href="https:\/\/research-a\.example\/article"/);

    includeUntrustedCitation = true;
    statusCode = 0;
    responseBody = null;
    await handler({
      method: "POST",
      body: {
        platform: "devto",
        mode: "new-post",
        researchFocus: "Evidence-based topic",
        apiKey: "test-devto-key",
      },
    }, response);
    assert.equal(statusCode, 502);
    assert.match(responseBody.error, /supplied Treg sources/);
    assert.equal(responseBody.trace.toolCalls.at(-1).status, "error");
    assert.match(writingPrompt, /A new evidence-backed guide/);
    assert.equal(tregCalls, 4);
    assert.equal(groqCalls, 2);

    insufficientResearch = true;
    statusCode = 0;
    responseBody = null;
    await handler({
      method: "POST",
      body: {
        platform: "devto",
        mode: "new-post",
        researchFocus: "Evidence-based topic",
        apiKey: "test-devto-key",
      },
    }, response);
    assert.equal(statusCode, 200);
    assert.equal(responseBody.action, "NO_OPPORTUNITY");
    assert.equal(responseBody.sources.length, 2);
    assert.equal(responseBody.draft, undefined);
    assert.equal(groqCalls, 2);
    assert.equal(responseBody.trace.toolCalls.some((call) => call.tool === "llm.create-research-draft"), false);
    assert.equal(tregCalls, 6);

    const ideas = await listResearchIdeas({
      platform: "devto",
      accountId: devtoAccountId("test-devto-key"),
      blogId: "devto",
    });
    assert.deepEqual(ideas.map((idea) => idea.title), ["A new evidence-backed guide"]);
  } finally {
    await closePostHistory();
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dataDir, { recursive: true, force: true });
  }
});
