import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const globalState = globalThis;
const HISTORY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS post_history (
    platform TEXT NOT NULL,
    account_id TEXT NOT NULL,
    blog_id TEXT NOT NULL,
    post_id TEXT NOT NULL,
    post_title TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    last_assessed_at TEXT NOT NULL,
    readiness TEXT NOT NULL,
    action TEXT NOT NULL,
    draft_id TEXT,
    last_run_id TEXT NOT NULL,
    PRIMARY KEY (platform, account_id, blog_id, post_id)
  )
`;
const RESEARCH_IDEA_SCHEMA = `
  CREATE TABLE IF NOT EXISTS research_ideas (
    platform TEXT NOT NULL,
    account_id TEXT NOT NULL,
    blog_id TEXT NOT NULL,
    idea_key TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    run_id TEXT NOT NULL,
    PRIMARY KEY (platform, account_id, blog_id, idea_key)
  )
`;
const AGENT_STATE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS agent_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS connected_accounts (
    platform TEXT PRIMARY KEY,
    encrypted_payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agent_runs (
    run_id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    account_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    action TEXT,
    summary TEXT,
    trace_json TEXT NOT NULL,
    result_json TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE TABLE IF NOT EXISTS scheduler_locks (
    lock_key TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )
`;

function databaseUrl() {
  return process.env.POSTGRES_URL || process.env.DATABASE_URL;
}

function postgresPool() {
  if (!globalState.gapilotHistoryPool) {
    const connectionString = databaseUrl();
    if (!connectionString) throw new Error("Postgres URL not configured");
    globalState.gapilotHistoryPool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
    });
  }
  return globalState.gapilotHistoryPool;
}

function sqliteDatabase() {
  if (!globalState.gapilotHistoryDb) {
    const dataDir = process.env.DATA_DIR || "./data";
    mkdirSync(dataDir, { recursive: true });
    const db = new DatabaseSync(resolve(dataDir, "gapilot.sqlite"));
    db.exec("PRAGMA journal_mode = WAL");
    globalState.gapilotHistoryDb = db;
  }
  return globalState.gapilotHistoryDb;
}

async function ensureSchema() {
  if (databaseUrl()) {
    const pool = postgresPool();
    await pool.query(HISTORY_SCHEMA);
    await pool.query("ALTER TABLE post_history ADD COLUMN IF NOT EXISTS post_title TEXT NOT NULL DEFAULT ''");
    await pool.query(RESEARCH_IDEA_SCHEMA);
    await pool.query(AGENT_STATE_SCHEMA);
    return;
  }
  if (process.env.VERCEL) {
    throw new Error("Configure POSTGRES_URL or DATABASE_URL for durable Vercel post history");
  }
  const db = sqliteDatabase();
  db.exec(HISTORY_SCHEMA);
  db.exec(RESEARCH_IDEA_SCHEMA);
  db.exec(AGENT_STATE_SCHEMA);
  const columns = db.prepare("PRAGMA table_info(post_history)").all();
  if (!columns.some((column) => column.name === "post_title")) {
    db.exec("ALTER TABLE post_history ADD COLUMN post_title TEXT NOT NULL DEFAULT ''");
  }
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function researchIdeaKey(title) {
  const normalized = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return sha256(normalized);
}

function credentialsKey() {
  const secret = process.env.BLOGGER_SESSION_SECRET;
  if (!secret) throw new Error("BLOGGER_SESSION_SECRET is required to store connected accounts");
  return createHash("sha256").update(secret).digest();
}

function encryptPayload(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", credentialsKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function decryptPayload(value) {
  const encrypted = Buffer.from(value, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", credentialsKey(), encrypted.subarray(0, 12));
  decipher.setAuthTag(encrypted.subarray(12, 28));
  return JSON.parse(Buffer.concat([
    decipher.update(encrypted.subarray(28)),
    decipher.final(),
  ]).toString("utf8"));
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export function devtoAccountId(apiKey) {
  return sha256(apiKey);
}

export async function selectNextPost({
  platform,
  accountId,
  blogId,
  posts,
  allowRepeatedRuns = false,
}) {
  if (!posts.length) return undefined;
  await ensureSchema();

  const rows = databaseUrl()
    ? (await postgresPool().query(
      `SELECT post_id, post_title, content_hash, last_assessed_at
       FROM post_history
       WHERE platform = $1 AND account_id = $2 AND blog_id = $3`,
      [platform, accountId, blogId],
    )).rows
    : sqliteDatabase().prepare(
      `SELECT post_id, post_title, content_hash, last_assessed_at
       FROM post_history
       WHERE platform = ? AND account_id = ? AND blog_id = ?`,
    ).all(platform, accountId, blogId);

  const byPostId = new Map(rows.map((row) => [row.post_id, row]));
  const candidates = posts.filter((post) => {
    const previous = byPostId.get(post.id);
    if (!previous || previous.content_hash !== sha256(post.content)) return true;
    return allowRepeatedRuns || previous.last_assessed_at.slice(0, 10) !== todayUtc();
  });
  candidates.sort((left, right) => {
    const leftLast = byPostId.get(left.id)?.last_assessed_at ?? "";
    const rightLast = byPostId.get(right.id)?.last_assessed_at ?? "";
    return leftLast.localeCompare(rightLast);
  });
  return candidates[0];
}

export async function recordPostAssessment({
  platform,
  accountId,
  blogId,
  post,
  readiness,
  action,
  runId,
  draftId = null,
}) {
  await ensureSchema();
  const values = [
    platform,
    accountId,
    blogId,
    post.id,
    post.title,
    sha256(post.content),
    new Date().toISOString(),
    readiness,
    action,
    draftId,
    runId,
  ];

  if (databaseUrl()) {
    await postgresPool().query(
      `INSERT INTO post_history
        (platform, account_id, blog_id, post_id, post_title, content_hash, last_assessed_at, readiness, action, draft_id, last_run_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (platform, account_id, blog_id, post_id) DO UPDATE SET
         post_title = EXCLUDED.post_title,
         content_hash = EXCLUDED.content_hash,
         last_assessed_at = EXCLUDED.last_assessed_at,
         readiness = EXCLUDED.readiness,
         action = EXCLUDED.action,
         draft_id = EXCLUDED.draft_id,
         last_run_id = EXCLUDED.last_run_id`,
      values,
    );
    return;
  }

  sqliteDatabase().prepare(
    `INSERT INTO post_history
      (platform, account_id, blog_id, post_id, post_title, content_hash, last_assessed_at, readiness, action, draft_id, last_run_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(platform, account_id, blog_id, post_id) DO UPDATE SET
       post_title = excluded.post_title,
       content_hash = excluded.content_hash,
       last_assessed_at = excluded.last_assessed_at,
       readiness = excluded.readiness,
       action = excluded.action,
       draft_id = excluded.draft_id,
       last_run_id = excluded.last_run_id`,
  ).run(...values);
}

export async function listPostHistory({ platform, accountId, blogId, limit = 20 }) {
  await ensureSchema();
  if (databaseUrl()) {
    const result = await postgresPool().query(
      `SELECT post_id, post_title, content_hash, last_assessed_at, readiness, action, draft_id, last_run_id
       FROM post_history
       WHERE platform = $1 AND account_id = $2 AND blog_id = $3
       ORDER BY last_assessed_at DESC
       LIMIT $4`,
      [platform, accountId, blogId, limit],
    );
    return result.rows;
  }
  return sqliteDatabase().prepare(
    `SELECT post_id, post_title, content_hash, last_assessed_at, readiness, action, draft_id, last_run_id
     FROM post_history
     WHERE platform = ? AND account_id = ? AND blog_id = ?
     ORDER BY last_assessed_at DESC
     LIMIT ?`,
  ).all(platform, accountId, blogId, limit);
}

export async function recordDraftCreated({
  platform,
  accountId,
  blogId,
  postId,
  draftId,
}) {
  await ensureSchema();
  if (databaseUrl()) {
    await postgresPool().query(
      `UPDATE post_history SET action = 'DRAFT_CREATED', draft_id = $1
       WHERE platform = $2 AND account_id = $3 AND blog_id = $4 AND post_id = $5`,
      [draftId, platform, accountId, blogId, postId],
    );
    return;
  }
  sqliteDatabase().prepare(
    `UPDATE post_history SET action = 'DRAFT_CREATED', draft_id = ?
     WHERE platform = ? AND account_id = ? AND blog_id = ? AND post_id = ?`,
  ).run(draftId, platform, accountId, blogId, postId);
}

export async function listResearchIdeas({ platform, accountId, blogId, limit = 30 }) {
  await ensureSchema();
  if (databaseUrl()) {
    const result = await postgresPool().query(
      `SELECT title, created_at, run_id
       FROM research_ideas
       WHERE platform = $1 AND account_id = $2 AND blog_id = $3
       ORDER BY created_at DESC
       LIMIT $4`,
      [platform, accountId, blogId, limit],
    );
    return result.rows;
  }
  return sqliteDatabase().prepare(
    `SELECT title, created_at, run_id
     FROM research_ideas
     WHERE platform = ? AND account_id = ? AND blog_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
  ).all(platform, accountId, blogId, limit);
}

export async function recordResearchIdea({ platform, accountId, blogId, title, runId }) {
  await ensureSchema();
  const values = [platform, accountId, blogId, researchIdeaKey(title), title, new Date().toISOString(), runId];
  if (databaseUrl()) {
    await postgresPool().query(
      `INSERT INTO research_ideas
        (platform, account_id, blog_id, idea_key, title, created_at, run_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (platform, account_id, blog_id, idea_key) DO UPDATE SET
         title = EXCLUDED.title,
         created_at = EXCLUDED.created_at,
         run_id = EXCLUDED.run_id`,
      values,
    );
    return;
  }
  sqliteDatabase().prepare(
    `INSERT INTO research_ideas
      (platform, account_id, blog_id, idea_key, title, created_at, run_id)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(platform, account_id, blog_id, idea_key) DO UPDATE SET
       title = excluded.title,
       created_at = excluded.created_at,
       run_id = excluded.run_id`,
  ).run(...values);
}

export async function saveConnectedAccount(platform, payload) {
  await ensureSchema();
  const values = [platform, encryptPayload(payload), new Date().toISOString()];
  if (databaseUrl()) {
    await postgresPool().query(
      `INSERT INTO connected_accounts (platform, encrypted_payload, updated_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (platform) DO UPDATE SET
         encrypted_payload = EXCLUDED.encrypted_payload,
         updated_at = EXCLUDED.updated_at`,
      values,
    );
    return;
  }
  sqliteDatabase().prepare(
    `INSERT INTO connected_accounts (platform, encrypted_payload, updated_at)
     VALUES (?,?,?)
     ON CONFLICT(platform) DO UPDATE SET
       encrypted_payload = excluded.encrypted_payload,
       updated_at = excluded.updated_at`,
  ).run(...values);
}

export async function getConnectedAccount(platform) {
  await ensureSchema();
  const row = databaseUrl()
    ? (await postgresPool().query(
      "SELECT encrypted_payload FROM connected_accounts WHERE platform = $1",
      [platform],
    )).rows[0]
    : sqliteDatabase().prepare(
      "SELECT encrypted_payload FROM connected_accounts WHERE platform = ?",
    ).get(platform);
  return row ? decryptPayload(row.encrypted_payload) : undefined;
}

export async function deleteConnectedAccount(platform) {
  await ensureSchema();
  if (databaseUrl()) {
    await postgresPool().query("DELETE FROM connected_accounts WHERE platform = $1", [platform]);
    return;
  }
  sqliteDatabase().prepare("DELETE FROM connected_accounts WHERE platform = ?").run(platform);
}

export async function getAgentSetting(key, fallback = "") {
  await ensureSchema();
  const row = databaseUrl()
    ? (await postgresPool().query(
      "SELECT setting_value FROM agent_settings WHERE setting_key = $1",
      [key],
    )).rows[0]
    : sqliteDatabase().prepare(
      "SELECT setting_value FROM agent_settings WHERE setting_key = ?",
    ).get(key);
  return row?.setting_value ?? fallback;
}

export async function setAgentSetting(key, value) {
  await ensureSchema();
  const values = [key, String(value), new Date().toISOString()];
  if (databaseUrl()) {
    await postgresPool().query(
      `INSERT INTO agent_settings (setting_key, setting_value, updated_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (setting_key) DO UPDATE SET
         setting_value = EXCLUDED.setting_value,
         updated_at = EXCLUDED.updated_at`,
      values,
    );
    return;
  }
  sqliteDatabase().prepare(
    `INSERT INTO agent_settings (setting_key, setting_value, updated_at)
     VALUES (?,?,?)
     ON CONFLICT(setting_key) DO UPDATE SET
       setting_value = excluded.setting_value,
       updated_at = excluded.updated_at`,
  ).run(...values);
}

export async function saveAgentRun({
  runId,
  platform,
  accountId,
  mode,
  status,
  action = null,
  summary = null,
  trace,
  result = null,
  startedAt,
  finishedAt = null,
}) {
  await ensureSchema();
  const values = [
    runId,
    platform,
    accountId,
    mode,
    status,
    action,
    summary,
    JSON.stringify(trace),
    result === null ? null : JSON.stringify(result),
    startedAt,
    finishedAt,
  ];
  if (databaseUrl()) {
    await postgresPool().query(
      `INSERT INTO agent_runs
        (run_id, platform, account_id, mode, status, action, summary, trace_json, result_json, started_at, finished_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (run_id) DO UPDATE SET
         status = EXCLUDED.status,
         action = EXCLUDED.action,
         summary = EXCLUDED.summary,
         trace_json = EXCLUDED.trace_json,
         result_json = EXCLUDED.result_json,
         finished_at = EXCLUDED.finished_at`,
      values,
    );
    return;
  }
  sqliteDatabase().prepare(
    `INSERT INTO agent_runs
      (run_id, platform, account_id, mode, status, action, summary, trace_json, result_json, started_at, finished_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(run_id) DO UPDATE SET
       status = excluded.status,
       action = excluded.action,
       summary = excluded.summary,
       trace_json = excluded.trace_json,
       result_json = excluded.result_json,
       finished_at = excluded.finished_at`,
  ).run(...values);
}

export async function listAgentRuns({ platform, accountId, limit = 20 }) {
  await ensureSchema();
  const rows = databaseUrl()
    ? (await postgresPool().query(
      `SELECT run_id, platform, account_id, mode, status, action, summary, trace_json, result_json, started_at, finished_at
       FROM agent_runs
       WHERE platform = $1 AND account_id = $2
       ORDER BY started_at DESC LIMIT $3`,
      [platform, accountId, limit],
    )).rows
    : sqliteDatabase().prepare(
      `SELECT run_id, platform, account_id, mode, status, action, summary, trace_json, result_json, started_at, finished_at
       FROM agent_runs
       WHERE platform = ? AND account_id = ?
       ORDER BY started_at DESC LIMIT ?`,
    ).all(platform, accountId, limit);
  return rows.map((row) => ({
    ...row,
    trace: JSON.parse(row.trace_json),
    result: row.result_json ? JSON.parse(row.result_json) : null,
  }));
}

export async function tryAcquireSchedulerLock(lockKey, ownerId, leaseMs = 30 * 60 * 1000) {
  await ensureSchema();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + leaseMs).toISOString();
  if (databaseUrl()) {
    const result = await postgresPool().query(
      `INSERT INTO scheduler_locks (lock_key, owner_id, expires_at)
       VALUES ($1,$2,$3)
       ON CONFLICT (lock_key) DO UPDATE SET
         owner_id = EXCLUDED.owner_id,
         expires_at = EXCLUDED.expires_at
       WHERE scheduler_locks.expires_at <= $4
       RETURNING owner_id`,
      [lockKey, ownerId, expiresAt, now.toISOString()],
    );
    return result.rows.length > 0;
  }
  const row = sqliteDatabase().prepare(
    `INSERT INTO scheduler_locks (lock_key, owner_id, expires_at)
     VALUES (?,?,?)
     ON CONFLICT(lock_key) DO UPDATE SET
       owner_id = excluded.owner_id,
       expires_at = excluded.expires_at
     WHERE scheduler_locks.expires_at <= ?
     RETURNING owner_id`,
  ).get(lockKey, ownerId, expiresAt, now.toISOString());
  return Boolean(row);
}

export async function releaseSchedulerLock(lockKey, ownerId) {
  await ensureSchema();
  if (databaseUrl()) {
    await postgresPool().query(
      "DELETE FROM scheduler_locks WHERE lock_key = $1 AND owner_id = $2",
      [lockKey, ownerId],
    );
    return;
  }
  sqliteDatabase().prepare(
    "DELETE FROM scheduler_locks WHERE lock_key = ? AND owner_id = ?",
  ).run(lockKey, ownerId);
}

export async function closePostHistory() {
  if (globalState.gapilotHistoryPool) {
    await globalState.gapilotHistoryPool.end();
    delete globalState.gapilotHistoryPool;
  }
  if (globalState.gapilotHistoryDb) {
    globalState.gapilotHistoryDb.close();
    delete globalState.gapilotHistoryDb;
  }
}
