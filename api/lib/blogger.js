import { google } from "googleapis";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function bloggerConfig() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: process.env.GOOGLE_REDIRECT_URI,
  };
}

export function createOAuthClient(redirectUri) {
  const config = bloggerConfig();
  if (!config.clientId || !config.clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required");
  }
  return new google.auth.OAuth2(config.clientId, config.clientSecret, redirectUri || config.redirectUri);
}

function sessionKey() {
  const secret = process.env.BLOGGER_SESSION_SECRET;
  if (!secret) throw new Error("BLOGGER_SESSION_SECRET is required");
  return createHash("sha256").update(secret).digest();
}

export function encryptCredentials(credentials) {
  const key = sessionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(credentials), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function decryptCredentials(cookie) {
  const key = sessionKey();
  const raw = Buffer.from(cookie, "base64url");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const encrypted = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8"));
}

export function readCredentialCookie(request) {
  const cookieHeader = request.headers?.cookie;
  if (!cookieHeader) return null;
  const pair = cookieHeader.split(";").map((item) => item.trim()).find((item) => item.startsWith("gapilot_blogger="));
  if (!pair) return null;
  const value = pair.slice(pair.indexOf("=") + 1);
  try {
    return decryptCredentials(decodeURIComponent(value));
  } catch {
    return null;
  }
}

export function credentialSession(request) {
  const value = readCredentialCookie(request);
  if (!value) return null;
  return value.credentials ? value : { credentials: value, blogId: null };
}

export function setCredentialCookie(response, credentials) {
  const value = encryptCredentials(
    credentials.credentials ? credentials : { credentials },
  );
  const secure = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  response.setHeader(
    "set-cookie",
    `gapilot_blogger=${encodeURIComponent(value)}; HttpOnly; ${secure ? "Secure; " : ""}SameSite=Lax; Path=/; Max-Age=${60 * 60 * 24 * 30}`,
  );
}

export function clearCredentialCookie(response) {
  const secure = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
  response.setHeader("set-cookie", `gapilot_blogger=; HttpOnly; ${secure ? "Secure; " : ""}SameSite=Lax; Path=/; Max-Age=0`);
}

export function setSelectedBlog(response, request, blogId) {
  const session = credentialSession(request);
  if (!session?.credentials) throw new Error("Blogger is not connected");
  setCredentialCookie(response, { ...session, blogId });
}

export async function getBloggerClient(request) {
  const session = credentialSession(request);
  if (!session?.credentials) throw new Error("Blogger is not connected");
  const oauth = createOAuthClient();
  oauth.setCredentials(session.credentials);
  return google.blogger({ version: "v3", auth: oauth });
}
