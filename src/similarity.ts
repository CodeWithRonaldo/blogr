import { stripHtml } from "./analyzer.ts";

function shingles(text: string, size = 7): Set<string> {
  const words = stripHtml(text).toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const result = new Set<string>();
  for (let i = 0; i <= words.length - size; i += 1) {
    result.add(words.slice(i, i + size).join(" "));
  }
  return result;
}

export function similarityRatio(left: string, right: string): number {
  const a = shingles(left);
  const b = shingles(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const item of a) {
    if (b.has(item)) overlap += 1;
  }
  return overlap / Math.max(1, Math.min(a.size, b.size));
}
