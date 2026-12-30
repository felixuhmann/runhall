import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { expect, it, onTestFinished } from "vite-plus/test";
import { thisHost } from "../../system/host.ts";
import { payerOf, signInOf } from "./account.ts";

it("takes only what signs in out of the settings of Claude Code", async () => {
  const home = await mkdtemp(resolve(tmpdir(), "runhall-sign-in-"));
  onTestFinished(() => rm(home, { recursive: true }));
  const host = { ...thisHost(), home, env: {} };
  expect(await signInOf(host)).toEqual({ env: {} });
  await mkdir(resolve(home, ".claude"));
  const write = (text: string) => writeFile(resolve(home, ".claude/settings.json"), text);
  await write(
    JSON.stringify({
      apiKeyHelper: "get-key",
      env: { ANTHROPIC_API_KEY: "a", CLAUDE_CODE_USE_BEDROCK: "1", EDITOR: "vi", MY_TOKEN: "b" },
      permissions: { allow: ["Bash"], defaultMode: "bypassPermissions" },
      hooks: { PreToolUse: [] },
      model: "opus",
    }),
  );
  expect(await signInOf(host)).toEqual({
    apiKeyHelper: "get-key",
    env: { ANTHROPIC_API_KEY: "a", CLAUDE_CODE_USE_BEDROCK: "1" },
  });
  await write("{");
  expect(await signInOf(host)).toEqual({});
});

it.each([
  [{ apiProvider: "firstParty" as const, subscriptionType: "Claude Max" }, "plan", "Max"],
  [{ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" }, "plan", null],
  [{ tokenSource: "apiKeyHelper" }, "api_key", null],
  [{ tokenSource: "none", apiKeySource: "ANTHROPIC_API_KEY" }, "api_key", null],
  [{ apiProvider: "bedrock" as const }, "cloud", null],
])("says who pays for %j", (account, pays, plan) => {
  expect(payerOf(account)).toEqual({ pays, plan });
});

it("knows when nobody is signed in", () => {
  expect(payerOf({ tokenSource: "none" })).toBeNull();
});
