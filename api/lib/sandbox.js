import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const SANDBOX_ACCOUNT_ID = "sandbox-blog";
export const SANDBOX_BLOG_ID = "sandbox-blog";

const SAMPLE_POSTS = [
  {
    id: "sb-101",
    title: "How to Set Up Automated Backups on Linux",
    url: "https://sandbox.dblogr.local/posts/automated-backups-linux",
    labels: ["Linux", "Backups", "DevOps"],
    updated: new Date(Date.now() - 420 * 86_400_000).toISOString(),
    content:
      "<p>Backing up your Linux server regularly is important so you do not lose data if a disk fails. You can use rsync or tar with cron jobs to copy files to another drive or remote server. Always test your backups to make sure you can restore them when needed.</p>",
  },
  {
    id: "sb-102",
    title: "Understanding TypeScript Utility Types in Practice",
    url: "https://sandbox.dblogr.local/posts/typescript-utility-types",
    labels: ["TypeScript", "Web Development"],
    updated: new Date(Date.now() - 10 * 86_400_000).toISOString(),
    content: `<h2>Why Utility Types Matter</h2>
<p>${"TypeScript provides built-in utility types such as Partial, Pick, Omit, and Record to transform existing interfaces without duplicating type definitions. ".repeat(22)}</p>
<img src="https://placehold.co/800x450/f1f2f5/555966?text=TypeScript+Utility+Types" alt="Diagram of TypeScript Partial, Pick, and Omit utility types" />
<h3>Practical Examples</h3>
<p>${"When building API handlers and React state models, combining Pick and Omit keeps request payloads strictly typed and prevents accidental field leaks. ".repeat(16)}</p>
<p>See the official <a href="https://www.typescriptlang.org/docs/handbook/utility-types.html">TypeScript Utility Types Handbook</a> for full signatures.</p>`,
  },
  {
    id: "sb-103",
    title: "Common Docker Networking Mistakes and How to Avoid Them",
    url: "https://sandbox.dblogr.local/posts/docker-networking-mistakes",
    labels: ["Docker", "Containers", "DevOps"],
    updated: new Date(Date.now() - 210 * 86_400_000).toISOString(),
    content:
      "<p>Many developers run into container connection refused errors because localhost inside a container refers to the container itself, not the host machine or sibling services. Creating a user-defined bridge network lets containers resolve each other by service name.</p>",
  },
];

export function listSandboxPosts() {
  return SAMPLE_POSTS.map((post) => ({
    ...post,
    html: post.content,
  }));
}

function draftsFilePath() {
  const dataDir = process.env.DATA_DIR || "./data";
  mkdirSync(dataDir, { recursive: true });
  return resolve(dataDir, "sandbox-drafts.json");
}

export function listSandboxDrafts() {
  const path = draftsFilePath();
  if (!existsSync(path)) return [];
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return [];
  }
}

export function saveSandboxDraft(draft) {
  const drafts = listSandboxDrafts();
  const id = `sb-draft-${Date.now()}`;
  const entry = {
    id,
    title: draft.title,
    description: draft.description || "",
    tags: draft.tags || [],
    html: draft.html || "",
    markdown: draft.markdown || "",
    published: false,
    isDraft: true,
    createdAt: new Date().toISOString(),
    url: `/runs/latest`,
  };
  drafts.unshift(entry);
  writeFileSync(draftsFilePath(), JSON.stringify(drafts.slice(0, 50), null, 2));
  return entry;
}
