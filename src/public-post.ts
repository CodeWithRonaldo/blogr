import type { BloggerPost } from "./types.ts";

function decodeHtml(value: string): string {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: "\"",
  };
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match);
}

function tagContent(html: string, tag: string): string | undefined {
  const match = html.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match?.[1] ? decodeHtml(match[1].replace(/<[^>]+>/g, " ").trim()) : undefined;
}

function attribute(html: string, names: string[]): string | undefined {
  for (const name of names) {
    const match = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"))
      ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`, "i"));
    if (match?.[1]) return decodeHtml(match[1]);
  }
  return undefined;
}

function extractContent(html: string): string {
  const candidates = [
    /<article\b[^>]*>([\s\S]*?)<\/article>/i,
    /<(?:div|main)\b[^>]*(?:class|id)=["'][^"']*(?:post-body|entry-content|post-content|article)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|main)>/i,
  ];
  for (const pattern of candidates) {
    const match = html.match(pattern);
    if (match?.[1]) {
      return match[1]
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
        .trim();
    }
  }
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  return body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, "")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, "")
    .trim();
}

export async function fetchPublicPost(url: string): Promise<BloggerPost> {
  const response = await fetch(url, {
    headers: { "user-agent": "Gapilot/0.1 (+terminal draft generator)" },
  });
  if (!response.ok) {
    throw new Error(`Post URL returned ${response.status}: ${await response.text()}`);
  }
  const html = await response.text();
  const title = attribute(html, ["og:title", "twitter:title"])
    ?? tagContent(html, "h1")
    ?? tagContent(html, "title")
    ?? url;
  const content = extractContent(html);
  const published = attribute(html, ["article:published_time", "date", "publish-date"]);
  const updated = attribute(html, ["article:modified_time", "og:updated_time"]);
  const post: BloggerPost = {
    id: encodeURIComponent(url),
    title,
    content,
    url,
    labels: [],
  };
  if (published) post.published = published;
  if (updated) post.updated = updated;
  return post;
}
