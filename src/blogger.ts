import { google } from "googleapis";
import { createServer } from "node:http";
import type { BloggerPost } from "./types.ts";
import type { RunStore } from "./state.ts";

export class BloggerProvider {
  private readonly oauth;
  private readonly api;
  private readonly blogId: string;
  private readonly redirectUri: string;

  constructor(
    blogId: string,
    clientId: string,
    clientSecret: string,
    redirectUri: string,
    storedCredentials: object | undefined,
  ) {
    this.blogId = blogId;
    this.redirectUri = redirectUri;
    this.oauth = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
    if (storedCredentials) {
      this.oauth.setCredentials(storedCredentials);
    }
    this.api = google.blogger({ version: "v3", auth: this.oauth });
  }

  get authUrl(): string {
    return this.oauth.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: ["https://www.googleapis.com/auth/blogger"],
    });
  }

  async login(store: RunStore): Promise<void> {
    const redirect = new URL(this.redirectUri);
    await new Promise<void>((resolve, reject) => {
      const server = createServer(async (request, response) => {
        try {
          const url = new URL(request.url ?? "/", redirect.origin);
          if (url.pathname !== redirect.pathname) {
            response.writeHead(404).end("Not found");
            return;
          }
          const code = url.searchParams.get("code");
          if (!code) {
            response.writeHead(400).end("Missing authorization code");
            return;
          }
          const result = await this.oauth.getToken(code);
          this.oauth.setCredentials(result.tokens);
          store.saveOAuth("google", result.tokens);
          response.writeHead(200, { "content-type": "text/html" });
          response.end("<html><body><h1>Gapilot authorized</h1><p>You can close this window.</p></body></html>");
          server.close();
          resolve();
        } catch (error) {
          response.writeHead(500).end("Authorization failed");
          reject(error);
        }
      });
      server.listen(Number(redirect.port || 8787), redirect.hostname);
      console.log(`Open this URL:\n${this.authUrl}\n`);
      console.log(`Waiting for Google authorization on ${redirect.toString()}...`);
    });
  }

  async listPosts(): Promise<BloggerPost[]> {
    const response = await this.api.posts.list({
      blogId: this.blogId,
      fetchBodies: true,
      status: ["LIVE"],
      maxResults: 500,
      orderBy: "updated",
    });
    return (response.data.items ?? []).map((item) => ({
      id: item.id ?? "",
      title: item.title ?? "",
      content: item.content ?? "",
      ...(item.url ? { url: item.url } : {}),
      labels: item.labels ?? [],
      ...(item.published ? { published: item.published } : {}),
      ...(item.updated ? { updated: item.updated } : {}),
    })).filter((post) => post.id);
  }

  async createDraft(post: BloggerPost, title: string, content: string, labels: string[]): Promise<string> {
    const response = await this.api.posts.insert({
      blogId: this.blogId,
      isDraft: true,
      requestBody: {
        title,
        content,
        labels,
      },
    });
    return response.data.id ?? post.id;
  }
}
