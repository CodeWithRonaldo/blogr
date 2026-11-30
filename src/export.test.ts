import test from "node:test";
import assert from "node:assert/strict";
import { createUniversalDraft, htmlToMarkdown, slugify } from "./export.ts";

test("slugify creates a URL-safe slug", () => {
  assert.equal(slugify("Secure Home Wi‑Fi: A Guide"), "secure-home-wi-fi-a-guide");
});

test("htmlToMarkdown converts headings, lists, and links", () => {
  const markdown = htmlToMarkdown(
    '<h2>Overview</h2><p>Read <a href="https://example.com">the guide</a>.</p><ul><li>Enable WPA3</li></ul>',
  );
  assert.match(markdown, /## Overview/);
  assert.match(markdown, /\[the guide\]\(https:\/\/example\.com\)/);
  assert.match(markdown, /- Enable WPA3/);
});

test("universal draft includes image plans and source metadata", () => {
  const draft = createUniversalDraft(
    {
      id: "1",
      title: "Original",
      content: "<p>Original</p>",
      labels: [],
      url: "https://example.com/original",
    },
    {
      title: "Updated",
      content: "<h2>Updated</h2>",
      labels: ["security"],
      summary: "A summary",
      images: [{
        brief: "Router settings diagram",
        alt: "Router security settings",
        caption: "Example router settings",
        placement: "section",
        licenseStatus: "original",
      }],
    },
  );
  assert.equal(draft.slug, "updated");
  assert.equal(draft.sourceUrl, "https://example.com/original");
  assert.equal(draft.images.length, 1);
});
