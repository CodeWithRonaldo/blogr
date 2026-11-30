export type Readiness =
  | "READY"
  | "NEEDS_MINOR_UPDATE"
  | "NEEDS_REWRITE"
  | "BLOCKED"
  | "NO_ACTION";

export type BloggerPost = {
  id: string;
  title: string;
  content: string;
  url?: string;
  labels: string[];
  published?: string;
  updated?: string;
};

export type PostCheck = {
  readiness: Readiness;
  score: number;
  reasons: string[];
};

export type ResearchSource = {
  title: string;
  url: string;
  summary: string;
  publishedAt?: string;
};

export type DraftResult = {
  title: string;
  content: string;
  labels: string[];
  summary: string;
  images: ImagePlan[];
};

export type ImagePlan = {
  brief: string;
  alt: string;
  caption: string;
  placement: "featured" | "after_intro" | "section";
  licenseStatus: "unverified" | "licensed" | "original";
};

export type UniversalDraft = {
  title: string;
  slug: string;
  summary: string;
  markdown: string;
  html: string;
  labels: string[];
  tags: string[];
  seo: {
    title: string;
    description: string;
  };
  images: ImagePlan[];
  sourceUrl: string;
  originalPostTitle: string;
};
