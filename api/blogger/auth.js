import { createOAuthClient } from "../lib/blogger.js";

export default async function handler(request, response) {
  if (request.method !== "GET") return response.status(405).json({ error: "Method not allowed" });
  try {
    const proto = request.headers["x-forwarded-proto"] || "http";
    const host = request.headers["x-forwarded-host"] || request.headers.host;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI
      || (host ? `${proto}://${host}/api/blogger/callback` : undefined);
    if (!redirectUri) throw new Error("Could not determine the OAuth redirect URL");
    const oauth = createOAuthClient(redirectUri);
    const state = crypto.randomUUID();
    response.setHeader(
      "set-cookie",
      `gapilot_oauth_state=${encodeURIComponent(state)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
    );
    const url = oauth.generateAuthUrl({
      access_type: "offline",
      prompt: "consent",
      scope: [
        "https://www.googleapis.com/auth/blogger",
        "https://www.googleapis.com/auth/userinfo.profile",
      ],
      state,
    });
    return response.redirect(url);
  } catch (error) {
    return response.status(500).json({ error: error instanceof Error ? error.message : String(error) });
  }
}
