import test from "node:test";
import assert from "node:assert/strict";
import { analyzePost, stripHtml } from "./analyzer.ts";
import type { BloggerPost } from "./types.ts";

test("stripHtml removes tags and collapses whitespace", () => {
  assert.equal(stripHtml("<h2>Hello</h2> <p>World &amp; friends</p>"), "Hello World & friends");
});

test("long structured post is ready", () => {
  const post: BloggerPost = {
    id: "1",
    title: "A useful complete post",
    content: `<h2>Overview</h2><p>${"Useful information ".repeat(150)}</p>
      <p>See <a href="https://example.com/source">source</a>.</p>
      <img alt="Example description" src="example.jpg">`,
    labels: ["testing"],
    updated: new Date().toISOString(),
  };
  assert.equal(analyzePost(post).readiness, "READY");
});

test("short post without structure needs a rewrite", () => {
  const post: BloggerPost = {
    id: "2",
    title: "Short",
    content: "<p>Too short.</p>",
    labels: [],
  };
  assert.equal(analyzePost(post).readiness, "NEEDS_REWRITE");
});
