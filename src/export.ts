import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BloggerPost, DraftResult, UniversalDraft } from "./types.ts";

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export function htmlToMarkdown(html: string): string {
  return html
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, "\n#### $1\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, "$1\n\n")
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, "**$1**")
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, "**$1**")
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, "*$1*")
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(?:ul|ol|div|figure|figcaption)[^>]*>/gi, "")
    .replace(/<\/(?:ul|ol|div|figure|figcaption)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function createUniversalDraft(
  post: BloggerPost,
  draft: DraftResult,
): UniversalDraft {
  const imagePlaceholders = draft.images.map((image) => {
    const marker = JSON.stringify({
      brief: image.brief,
      alt: image.alt,
      caption: image.caption,
      licenseStatus: image.licenseStatus,
    });
    return `<!-- GAPILOT_IMAGE: ${marker} -->`;
  }).join("\n");
  const htmlPlaceholders = draft.images.map((image) =>
    `<figure data-gapilot-image="${image.licenseStatus}">\n`
    + `  <div role="img" aria-label="${image.alt.replace(/"/g, "&quot;")}">`
    + `[IMAGE PLACEHOLDER: ${image.brief}]</div>\n`
    + `  <figcaption>${image.caption}</figcaption>\n`
    + `</figure>`,
  ).join("\n");
  const markdownPlaceholders = draft.images.map((image) =>
    `\n<!-- GAPILOT_IMAGE: ${image.brief} -->\n`
    + `[IMAGE PLACEHOLDER: ${image.brief}]\n\n`
    + `Alt: ${image.alt}\n\n`
    + `*${image.caption}*\n`,
  ).join("");

  return {
    title: draft.title,
    slug: slugify(draft.title),
    summary: draft.summary,
    markdown: `${htmlToMarkdown(draft.content)}${markdownPlaceholders}${imagePlaceholders ? `\n${imagePlaceholders}\n` : ""}`,
    html: `${draft.content}${htmlPlaceholders ? `\n${htmlPlaceholders}\n` : ""}`,
    labels: draft.labels,
    tags: draft.labels,
    seo: {
      title: draft.title,
      description: draft.summary,
    },
    images: draft.images,
    sourceUrl: post.url ?? "",
    originalPostTitle: post.title,
  };
}

export function saveUniversalDraft(
  dataDir: string,
  draft: UniversalDraft,
): { json: string; html: string; markdown: string } {
  const dir = resolve(dataDir, "drafts", draft.slug);
  mkdirSync(dir, { recursive: true });
  const json = resolve(dir, "draft.json");
  const html = resolve(dir, "draft.html");
  const markdown = resolve(dir, "draft.md");

  const frontMatter = [
    "---",
    `title: "${draft.title.replace(/"/g, '\\"')}"`,
    `slug: "${draft.slug}"`,
    `description: "${draft.summary.replace(/"/g, '\\"')}"`,
    `tags: [${draft.tags.map((tag) => `"${tag.replace(/"/g, '\\"')}"`).join(", ")}]`,
    `canonical_url: "${draft.sourceUrl}"`,
    "---",
    "",
  ].join("\n");

  writeFileSync(json, JSON.stringify(draft, null, 2));
  writeFileSync(html, draft.html);
  writeFileSync(markdown, `${frontMatter}${draft.markdown}\n`);
  return { json, html, markdown };
}
