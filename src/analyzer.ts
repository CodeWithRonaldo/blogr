import { createHash } from "node:crypto";
import type { BloggerPost, PostCheck } from "./types.ts";

const HTML_TAG = /<[^>]*>/g;

export function postHash(post: BloggerPost): string {
  return createHash("sha256").update(post.content).digest("hex");
}

export function stripHtml(html: string): string {
  return html
    .replace(HTML_TAG, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function analyzePost(post: BloggerPost): PostCheck {
  const text = stripHtml(post.content);
  const words = text.split(/\s+/).filter(Boolean);
  const reasons: string[] = [];
  let score = 100;

  if (!post.title.trim()) {
    score -= 20;
    reasons.push("Missing title");
  }
  if (words.length < 300) {
    score -= 20;
    reasons.push("Post is shorter than 300 words");
  }
  if (!/<h[1-6][^>]*>/i.test(post.content)) {
    score -= 15;
    reasons.push("No heading hierarchy found");
  }
  if (!/\bhttps?:\/\/[^ <>"']+/i.test(post.content)) {
    score -= 10;
    reasons.push("No external or source links found");
  }
  if (!post.labels.length) {
    score -= 5;
    reasons.push("No labels found");
  }
  if (!/<img\b[^>]*alt=["'][^"']+["']/i.test(post.content)) {
    score -= 10;
    reasons.push("Images are missing descriptive alt text");
  }
  if (!post.updated) {
    score -= 10;
    reasons.push("No Blogger updated timestamp available");
  } else {
    const ageDays = (Date.now() - Date.parse(post.updated)) / 86_400_000;
    if (ageDays > 365) {
      score -= 25;
      reasons.push("Post has not been updated in over one year");
    } else if (ageDays > 180) {
      score -= 10;
      reasons.push("Post has not been updated in over six months");
    }
  }

  score = Math.max(0, score);
  let readiness: PostCheck["readiness"];
  if (score >= 85) readiness = "READY";
  else if (score >= 65) readiness = "NEEDS_MINOR_UPDATE";
  else readiness = "NEEDS_REWRITE";

  return { readiness, score, reasons };
}

