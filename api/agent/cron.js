import { timingSafeEqual } from "node:crypto";
import { runScheduledAgent } from "./scheduler.js";

function isAuthorized(request, secret) {
  const authorization = request.headers?.authorization || "";
  const expected = `Bearer ${secret}`;
  const actualBytes = Buffer.from(authorization);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length
    && timingSafeEqual(actualBytes, expectedBytes);
}

export default async function handler(request, response) {
  if (request.method !== "GET") return response.status(405).json({ error: "Method not allowed" });
  const secret = process.env.CRON_SECRET;
  if (!secret) return response.status(503).json({ error: "CRON_SECRET is required for scheduled execution" });
  if (!isAuthorized(request, secret)) return response.status(401).json({ error: "Unauthorized" });
  try {
    const result = await runScheduledAgent();
    return response.status(200).json(result);
  } catch (error) {
    return response.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
