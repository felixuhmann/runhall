import { computerOptions } from "../modules/computers/host.service.ts";
import { openEmbedder } from "../platform/embedder.ts";
import type { readEnv } from "../platform/env.ts";
import { smtpMailer } from "../platform/smtp.ts";
import type { RuntimeOptions } from "./create-runtime.ts";

type Env = ReturnType<typeof readEnv>;

/** What only tests may use. Nobody can switch it on for the data of a real installation. */
const forTests = (env: Env): Pick<RuntimeOptions, "testToolOrigins" | "harnesses"> =>
  env.NODE_ENV === "development" &&
  env.TEST_TOOL_PORT &&
  new URL(env.DATABASE_URL).pathname.startsWith("/runhall_test_")
    ? {
        testToolOrigins: ["http://127.0.0.1:" + env.TEST_TOOL_PORT],
        harnesses: ["claude", "codex", "scripted"],
      }
    : { testToolOrigins: [], harnesses: ["claude", "codex"] };

export const runtimeOptions = (env: Env): RuntimeOptions => ({
  baseUrl: env.BASE_URL,
  databaseUrl: env.DATABASE_URL,
  authSecret: env.AUTH_SECRET,
  encryptionSecret: env.ENCRYPTION_KEY,
  ...forTests(env),
  privateModelOrigins: env.PRIVATE_MODEL_ORIGINS,
  rateLimit: env.NODE_ENV !== "development",
  gitHubMirror: env.GITHUB_MIRROR,
  computers: env.COMPUTER_IMAGE
    ? computerOptions({ image: env.COMPUTER_IMAGE, awake: env.COMPUTERS_AWAKE })
    : null,
  embed: openEmbedder(env.SEARCH_MODEL),
  mailer: smtpMailer({ url: env.SMTP_URL, from: env.MAIL_FROM }),
});
