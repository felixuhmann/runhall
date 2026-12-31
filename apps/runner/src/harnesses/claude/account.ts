import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { AccountInfo, Settings } from "@anthropic-ai/claude-agent-sdk";
import type { ReadyHarness } from "@company/shared";
import { z } from "zod";
import type { Host } from "../../system/host.ts";

/** Programs of the person that get a key or renew a sign-in. */
const helpers = [
  "apiKeyHelper",
  "awsAuthRefresh",
  "awsCredentialExport",
  "gcpAuthRefresh",
  "proxyAuthHelper",
] as const satisfies ReadonlyArray<keyof Settings>;

/** The variables that Claude Code documents for signing in, choosing a provider and reaching it. */
const variables =
  /^(?:ANTHROPIC_\w+|AWS_\w+|AZURE_\w+|GOOGLE_\w+|VERTEX_REGION_\w+|CLOUD_ML_\w+|CLAUDE_CODE_(?:USE_\w+|SKIP_\w+_AUTH|OAUTH_\w+|API_KEY_HELPER_TTL_MS|CLIENT_CERT|CLIENT_KEY|CLIENT_KEY_PASSPHRASE)|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$/u;

const stored = z.object({
  env: z.record(z.string(), z.string()).optional(),
  ...Object.fromEntries(helpers.map((name) => [name, z.string().optional()])),
});

/**
 * The part of the person's settings of Claude Code that signs in. The rest stays out, because their
 * rules would allow calls and their hooks would run without Runhall.
 */
export async function signInOf({ env, home }: Host): Promise<Settings> {
  const file = resolve(env.CLAUDE_CONFIG_DIR ?? resolve(home, ".claude"), "settings.json");
  const text = await readFile(file, "utf8").catch(() => "{}");
  let settings: z.infer<typeof stored>;
  try {
    settings = stored.parse(JSON.parse(text));
  } catch {
    // Claude Code does not start with a broken file either, and says so to its person.
    return {};
  }
  const { env: all = {}, ...signsIn } = settings;
  return {
    ...signsIn,
    env: Object.fromEntries(Object.entries(all).filter(([name]) => variables.test(name))),
  };
}

/** Who pays for this sign-in. Null when there is none. Email and organization stay here. */
export function payerOf({
  apiProvider = "firstParty",
  apiKeySource = "none",
  tokenSource = "none",
  subscriptionType,
}: AccountInfo): Pick<ReadyHarness, "pays" | "plan"> | null {
  if (apiProvider !== "firstParty") {
    return { pays: "cloud", plan: null };
  }
  if (apiKeySource !== "none" || ["apiKeyHelper", "ANTHROPIC_AUTH_TOKEN"].includes(tokenSource)) {
    return { pays: "api_key", plan: null };
  }
  // A sign-in with a plan names only the plan. A long-lived token of one does not name it.
  if (subscriptionType || tokenSource === "CLAUDE_CODE_OAUTH_TOKEN") {
    return { pays: "plan", plan: subscriptionType?.replace(/^Claude /u, "") ?? null };
  }
  return tokenSource === "none" ? null : { pays: "api_key", plan: null };
}
