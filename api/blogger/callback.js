import { createOAuthClient, setCredentialCookie } from "../lib/blogger.js";
import { saveConnectedAccount } from "../lib/post-history.js";

function appUrl(path) {
  const base = (process.env.APP_URL || "http://127.0.0.1:5173").replace(/\/$/, "");
  return `${base}${path}`;
}

export default async function handler(request, response) {
  if (request.method !== "GET") return response.status(405).json({ error: "Method not allowed" });
  const code = request.query?.code;
  const state = request.query?.state;
  const cookieHeader = request.headers?.cookie;
  const stateCookie = cookieHeader?.split(";").map((item) => item.trim()).find((item) => item.startsWith("gapilot_oauth_state="));
  const expectedState = stateCookie ? decodeURIComponent(stateCookie.slice(stateCookie.indexOf("=") + 1)) : null;
  if (!state || state !== expectedState) return response.redirect(appUrl("/connect/blogger?error=invalid-state"));
  if (!code) return response.redirect(appUrl("/connect/blogger?error=missing-code"));
  try {
    const proto = request.headers["x-forwarded-proto"] || "http";
    const host = request.headers["x-forwarded-host"] || request.headers.host;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI
      || (host ? `${proto}://${host}/api/blogger/callback` : undefined);
    if (!redirectUri) throw new Error("Could not determine the OAuth redirect URL");
    const oauth = createOAuthClient(redirectUri);
    const { tokens } = await oauth.getToken(code);
    await saveConnectedAccount("blogger", { credentials: tokens, blogId: null });
    setCredentialCookie(response, tokens);
    return response.redirect(appUrl("/connect/blogger?connected=1"));
  } catch (error) {
    const message = encodeURIComponent(error instanceof Error ? error.message : "Authorization failed");
    return response.redirect(appUrl(`/connect/blogger?error=${message}`));
  }
}
