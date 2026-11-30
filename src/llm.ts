import type { DraftResult, ResearchSource, BloggerPost, ImagePlan } from "./types.ts";

type LlmJson = {
  title?: unknown;
  content?: unknown;
  labels?: unknown;
  summary?: unknown;
  images?: unknown;
};

export class LlmProvider {
  private readonly groqKey: string | undefined;
  private readonly groqModel: string;
  private readonly geminiKeys: string[];
  private readonly geminiModel: string;

  constructor(
    groqKey: string | undefined,
    groqModel = "llama-3.3-70b-versatile",
    geminiKeys: string[] = [],
    geminiModel = "gemini-2.5-flash",
  ) {
    this.groqKey = groqKey;
    this.groqModel = groqModel;
    this.geminiKeys = geminiKeys;
    this.geminiModel = geminiModel;
  }

  async createDraft(
    post: BloggerPost,
    sources: ResearchSource[],
  ): Promise<DraftResult> {
    const prompt = `You are updating an existing blog post.

Requirements:
- Produce a complete, original Blogger HTML draft.
- Preserve the subject and useful facts from the source post.
- Preserve existing image elements and their src/attribution when useful; do not remove or relocate them unless the update brief specifically requires it.
- Add no external image URLs automatically. For a new image, insert a placeholder figure:
  <!-- GAPILOT_IMAGE: {"brief":"...","alt":"...","caption":"...","licenseStatus":"unverified"} -->
- Prefer original diagrams or clearly licensed assets after human verification.
- Use researched facts only as a grounding source; do not copy passages.
- Write natural, specific prose with a clear heading hierarchy.
- Include a meta summary in the JSON response.
- Keep labels concise.
- Return only valid JSON with keys: title, content, labels, summary, images.
- Include 1-3 image plans in "images". Do not invent image URLs or claim that an image is licensed.
- Each image plan must contain brief, alt, caption, placement ("featured", "after_intro", or "section"), and licenseStatus ("unverified", "licensed", or "original"). Prefer "original" for diagrams or "unverified" until a licensed source is verified.
- HTML content must use h2/h3, paragraphs, lists, and descriptive image alt text only if images are included.
- Cite source URLs in the HTML using meaningful links.

ORIGINAL POST TITLE:
${post.title}

ORIGINAL POST HTML:
${post.content}

RESEARCH SOURCE SUMMARIES:
${JSON.stringify(sources, null, 2)}
`;

    const failures: string[] = [];

    if (this.groqKey) {
      try {
        const result = await this.callGroq(prompt);
        if (result) return result;
        failures.push("Groq: provider returned no draft");
      } catch (error) {
        failures.push(`Groq: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    for (let index = 0; index < this.geminiKeys.length; index += 1) {
      const key = this.geminiKeys[index];
      if (!key) continue;
      try {
        const result = await this.callGemini(prompt, key);
        if (result) return result;
        failures.push(`Gemini ${index + 1}: provider returned no draft`);
      } catch (error) {
        failures.push(`Gemini ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    throw new Error(`No LLM provider succeeded${failures.length ? ` (${failures.join("; ")})` : ""}`);
  }

  private async callGroq(prompt: string): Promise<DraftResult | undefined> {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.groqKey}`,
      },
      body: JSON.stringify({
        model: this.groqModel,
        temperature: 0.35,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "You create accurate, original HTML blog drafts." },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`HTTP ${response.status}${detail ? `: ${detail.slice(0, 500)}` : ""}`);
    }
    const body = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = body.choices?.[0]?.message?.content;
    return content ? this.parseDraft(content) : undefined;
  }

  private async callGemini(prompt: string, key: string): Promise<DraftResult | undefined> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiModel)}:generateContent?key=${encodeURIComponent(key)}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        generationConfig: {
          temperature: 0.35,
          responseMimeType: "application/json",
        },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`HTTP ${response.status}${detail ? `: ${detail.slice(0, 500)}` : ""}`);
    }
    const body = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const content = body.candidates?.[0]?.content?.parts?.[0]?.text;
    return content ? this.parseDraft(content) : undefined;
  }

  private parseDraft(text: string): DraftResult {
    const json = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as LlmJson;
    if (
      typeof json.title !== "string"
      || typeof json.content !== "string"
      || !Array.isArray(json.labels)
      || typeof json.summary !== "string"
      || !Array.isArray(json.images)
    ) {
      throw new Error("LLM returned an invalid draft structure");
    }
    const labels = json.labels.filter((label): label is string => typeof label === "string");
    const images = json.images.flatMap((item): ImagePlan[] => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      if (
        typeof record.brief !== "string"
        || typeof record.alt !== "string"
        || typeof record.caption !== "string"
        || !["featured", "after_intro", "section"].includes(String(record.placement))
        || !["unverified", "licensed", "original"].includes(String(record.licenseStatus))
      ) {
        return [];
      }
      return [{
        brief: record.brief,
        alt: record.alt,
        caption: record.caption,
        placement: record.placement as ImagePlan["placement"],
        licenseStatus: record.licenseStatus as ImagePlan["licenseStatus"],
      }];
    });
    return {
      title: json.title.trim(),
      content: json.content,
      labels,
      summary: json.summary,
      images,
    };
  }
}
