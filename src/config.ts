import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().default("http://127.0.0.1:8787/oauth/callback"),
  BLOGGER_BLOG_ID: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_API_KEY_2: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.8-flash"),
  TREG_TOKEN: z.string().optional(),
  TREG_ENDPOINT: z.string().default("https://treg.to"),
  DATA_DIR: z.string().default("./data"),
  KILL_SWITCH: z.enum(["true", "false"]).default("false"),
  APPROVAL_REQUIRED: z.enum(["true", "false"]).default("false"),
});

export const config = envSchema.parse(process.env);
