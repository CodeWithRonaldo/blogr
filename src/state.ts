import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { BloggerPost, PostCheck } from "./types.ts";

export class RunStore {
  readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(resolve(dataDir, "gapilot.sqlite"));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS posts (
        id TEXT PRIMARY KEY,
        content_hash TEXT NOT NULL,
        last_assessed_at TEXT,
        readiness TEXT,
        draft_id TEXT,
        error TEXT,
        updated_at TEXT NOT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id TEXT NOT NULL,
        status TEXT NOT NULL,
        report TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS oauth (
        provider TEXT PRIMARY KEY,
        credentials TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  wasAssessedToday(postId: string): boolean {
    const row = this.db.prepare(
      "SELECT last_assessed_at FROM posts WHERE id = ?",
    ).get(postId) as { last_assessed_at: string | null } | undefined;
    if (!row?.last_assessed_at) return false;
    const date = new Date(row.last_assessed_at);
    const now = new Date();
    return date.getUTCFullYear() === now.getUTCFullYear()
      && date.getUTCMonth() === now.getUTCMonth()
      && date.getUTCDate() === now.getUTCDate();
  }

  recordAssessment(post: BloggerPost, hash: string, check: PostCheck): void {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO posts (id, content_hash, last_assessed_at, readiness, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        content_hash = excluded.content_hash,
        last_assessed_at = excluded.last_assessed_at,
        readiness = excluded.readiness,
        updated_at = excluded.updated_at
    `).run(post.id, hash, now, check.readiness, now);
  }

  recordDraft(postId: string, draftId: string): void {
    this.db.prepare(
      "UPDATE posts SET draft_id = ?, updated_at = ? WHERE id = ?",
    ).run(draftId, new Date().toISOString(), postId);
  }

  recordRun(postId: string, status: string, report: unknown): void {
    this.db.prepare(
      "INSERT INTO runs (post_id, status, report, created_at) VALUES (?, ?, ?, ?)",
    ).run(postId, status, JSON.stringify(report), new Date().toISOString());
  }

  saveOAuth(provider: string, credentials: object): void {
    this.db.prepare(`
      INSERT INTO oauth (provider, credentials, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(provider) DO UPDATE SET
        credentials = excluded.credentials,
        updated_at = excluded.updated_at
    `).run(provider, JSON.stringify(credentials), new Date().toISOString());
  }

  loadOAuth(provider: string): object | undefined {
    const row = this.db.prepare(
      "SELECT credentials FROM oauth WHERE provider = ?",
    ).get(provider) as { credentials: string } | undefined;
    return row ? JSON.parse(row.credentials) as object : undefined;
  }

  listRecent(limit = 10): unknown[] {
    return this.db.prepare(
      "SELECT * FROM runs ORDER BY id DESC LIMIT ?",
    ).all(limit);
  }
}
