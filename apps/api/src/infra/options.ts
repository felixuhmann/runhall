import type { RuntimeOptions } from "../services/runtime.ts";
import type { readEnv } from "./env.ts";
import { smtpMailer } from "./smtp.ts";

/** What the API and the worker share. */
export const runtimeOptions = (env: ReturnType<typeof readEnv>): RuntimeOptions => ({
  baseUrl: env.BASE_URL,
  databaseUrl: env.DATABASE_URL,
  authSecret: env.AUTH_SECRET,
  encryptionSecret: env.ENCRYPTION_KEY,
  privateModelOrigins: env.PRIVATE_MODEL_ORIGINS,
  rateLimit: env.NODE_ENV !== "development",
  mailer: smtpMailer({ url: env.SMTP_URL, from: env.MAIL_FROM }),
});
