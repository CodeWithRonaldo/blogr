import type { ResearchSource } from "./types.ts";

export class TregResearch {
  private readonly token: string;
  private readonly endpoint: string;

  constructor(
    token: string,
    endpoint: string,
  ) {
    this.token = token;
    this.endpoint = endpoint;
  }

  async search(query: string): Promise<ResearchSource[]> {
    const endpoint = this.endpoint.replace(/\/$/, "");
    const response = await fetch(`${endpoint}/call/treg.web.search`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-treg-token": this.token,
      },
      body: JSON.stringify({ q: query, limit: 8, contents: true }),
    });

    if (!response.ok) {
      throw new Error(`Treg returned ${response.status}: ${await response.text()}`);
    }

    const body = await response.json() as Record<string, unknown>;
    const nested = body.output && typeof body.output === "object"
      ? body.output as Record<string, unknown>
      : body;
    const rawResults = Array.isArray(nested.results)
      ? nested.results
      : Array.isArray(body.results)
        ? body.results
        : [];

    return rawResults.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      const url = typeof record.url === "string"
        ? record.url
        : typeof record.link === "string"
          ? record.link
          : undefined;
      if (!url) return [];
      const highlights = Array.isArray(record.highlights)
        ? record.highlights.filter((h): h is string => typeof h === "string" && Boolean(h.trim())).join("\n\n")
        : "";
      const source: ResearchSource = {
        title: typeof record.title === "string" ? record.title : url,
        url,
        summary: typeof record.summary === "string"
          ? record.summary
          : typeof record.snippet === "string"
            ? record.snippet
            : typeof record.content === "string"
              ? record.content
              : typeof record.text === "string"
                ? record.text
                : highlights,
      };
      if (typeof record.publishedAt === "string") {
        source.publishedAt = record.publishedAt;
      }
      return [source];
    });
  }
}
