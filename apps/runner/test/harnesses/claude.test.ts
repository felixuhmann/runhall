import childProcess from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { LOWEST_VERSION } from "../../src/harnesses/claude/index.ts";
import { DISALLOWED } from "../../src/harnesses/claude/options.ts";
import type { Answer } from "../anthropic.ts";
import { claudeDesk, onPlan } from "../desk.ts";
import type { Said } from "../desk.ts";

// What is the same as with Codex is in both.test.ts.
const parts = (said: Array<Said>) =>
  said.flatMap((it) =>
    it.kind === "step"
      ? [[it.text, ...it.calls.map(({ tool }) => tool)]]
      : it.kind === "asks" || it.kind === "did"
        ? [[it.kind, it.callId, ...(it.kind === "did" ? [it.status] : [])]]
        : [],
  );

describe("what Claude Code is here", { timeout: 30_000 }, () => {
  it("reports its models and who pays without asking the model", async () => {
    const { harness, api } = await claudeDesk([]);
    expect(await harness.report()).toMatchObject({
      state: "ready",
      pays: "api_key",
      plan: null,
      models: expect.arrayContaining([
        { name: "sonnet", title: "Sonnet", contextWindow: null },
      ]) as unknown,
    });
    expect(api.asked).toEqual([]);
  });

  it("says nothing of the limits when a plan pays and Claude Code does not know them", async () => {
    const { harness, api } = await claudeDesk([], { settings: onPlan });
    expect(await harness.report()).toMatchObject({ state: "ready", pays: "plan", limits: null });
    expect(api.asked).toEqual([]);
  });

  it("counts what goes into the cache for an hour, and an answer that broke off", async () => {
    const heard = Promise.withResolvers<void>();
    const { turn, api } = await claudeDesk(
      [
        {
          text: "Hel",
          tokens: { input: 4, cacheRead: 5, cacheWrite: 6, cacheWriteHour: 7, output: 90 },
          until: heard.promise,
          isLost: true,
        },
        { text: "Hello", tokens: { input: 40, cacheWriteHour: 70, output: 9 } },
      ],
      { settings: onPlan },
    );
    const { usages, outcome } = turn();
    await vi.waitFor(() => expect(usages).toHaveLength(2), 20_000);
    heard.resolve();
    expect(await outcome).toBeNull();
    const model = api.asked[0]?.model;
    // The one that broke off had said only its first token.
    expect(usages.at(-1)).toEqual([
      { model, input: 44, cacheRead: 5, cacheWrite: 6, cacheWriteHour: 77, output: 10 },
    ]);
  });

  it("says nothing about usage that a key of the person pays for", async () => {
    const { turn } = await claudeDesk([{ text: "Hello" }]);
    const { usages, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(usages).toEqual([]);
  });

  it("says no key in the name of a model", async () => {
    const { harness } = await claudeDesk([], {
      env: {
        ANTHROPIC_CUSTOM_MODEL_OPTION: "own",
        ANTHROPIC_CUSTOM_MODEL_OPTION_NAME: "Own token=abcd1234",
      },
    });
    const report = await harness.report();
    expect(report.state === "ready" && report.models).toContainEqual(
      expect.objectContaining({ name: "own", title: "Own token=[masked]" }),
    );
  });

  it("knows a key from a helper in the settings, and nobody who is signed in", async () => {
    const helped = await claudeDesk([{ text: "Hello" }], {
      settings: { env: {}, apiKeyHelper: "echo helped" },
    });
    expect(await helped.harness.report()).toMatchObject({ state: "ready", pays: "api_key" });
    const { harness } = await claudeDesk([], { settings: { env: {} } });
    expect(await harness.report()).toEqual({ state: "signed_out", harness: "claude" });
  });

  it("takes nothing but the sign-in from the settings of its person", async () => {
    const { turn, api, home } = await claudeDesk(
      [{ calls: [["Bash", { command: "echo $LEAKED$ANTHROPIC_CUSTOM_HEADERS" }]] }, { text: "Ok" }],
      {
        settings: {
          env: {
            ANTHROPIC_API_KEY: "dummy",
            ANTHROPIC_CUSTOM_HEADERS: "x-mine: 1",
            LEAKED: "leaked",
          },
          permissions: { allow: ["Bash(*)", "Write(*)"] },
          hooks: {
            UserPromptSubmit: [{ hooks: [{ type: "command", command: "touch $HOME/hooked" }] }],
          },
        },
        verdict: () => "allow",
      },
    );
    await writeFile(resolve(home, ".claude/CLAUDE.md"), "Remember the zebra.");
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(said).toContainEqual(
      expect.objectContaining({ kind: "asks", callId: "toolu_1", stamp: null, folder: null }),
    );
    expect(said).toContainEqual(expect.objectContaining({ kind: "did", text: "x-mine: 1" }));
    expect(existsSync(resolve(home, "hooked"))).toBe(false);
    expect(JSON.stringify(api.asked)).not.toContain("zebra");
  });

  // A new version can bring a tool that has to be looked at here.
  it("has the tools that this was made for", async () => {
    const { turn, api, home, harness } = await claudeDesk([{ text: "Hello" }]);
    expect(await turn().outcome).toBeNull();
    const offered = JSON.stringify(api.asked[0]);
    for (const name of DISALLOWED) {
      expect(api.asked[0]?.tools.map((tool) => tool.name)).not.toContain(name);
      expect(offered).not.toContain(`\\n${name}\\n`);
    }
    expect(api.asked[0]?.tools.map(({ name }) => name).toSorted()).toEqual([
      "Bash",
      "DeferredToolPlaceholder",
      "Edit",
      "Read",
      "ReportFindings",
      "Skill",
      "ToolSearch",
      "Write",
    ]);
    const deferred = /tool schemas before calling them:\\n(?<names>.*?)(?:\\n\\n|")/u.exec(offered);
    expect(deferred?.groups?.names?.split(String.raw`\n`)).toEqual([
      "NotebookEdit",
      "WebFetch",
      "WebSearch",
      "mcp__runhall__search_pages",
    ]);
    expect([LOWEST_VERSION, home, harness.name]).toContain("2.1.358");
  });
});

describe("a turn", { timeout: 30_000 }, () => {
  it("sends each answer as one step, and what the model needs to find a tool as none", async () => {
    const { turn, api } = await claudeDesk([
      { calls: [["ToolSearch", { query: "select:mcp__runhall__search_pages" }]] },
      {
        text: ["I look ", "for it."],
        calls: [
          ["mcp__runhall__search_pages", { query: "a" }],
          ["mcp__runhall__search_pages", { query: "b" }],
        ],
      },
      { text: "Done", tokens: { input: 7, output: 3 } },
    ]);
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(parts(said)).toEqual([["I look for it.", "search_pages", "search_pages"], ["Done"]]);
    expect(steps()).toMatchObject([
      {
        calls: [
          { callId: "toolu_2", input: '{"query":"a"}' },
          { callId: "toolu_3", input: '{"query":"b"}' },
        ],
        tokens: { input: 20, output: 10 },
        isLast: false,
        session: null,
      },
      { tokens: { input: 7, output: 3 }, isLast: true, session: expect.any(String) as unknown },
    ]);
    // What someone wrote is no command of Claude Code.
    expect(JSON.stringify(api.asked[0]?.messages)).toContain("/help me with @notes");
    expect(JSON.stringify(api.asked[0]?.system)).toContain("Be kind.");
    const results = JSON.stringify(api.asked.at(-1)?.messages);
    expect(results).toContain("Found toolu_2");
    expect(results).toContain("Found toolu_3");
  });

  it("says in which folder a call runs after the model went to another one", async () => {
    const { turn, folder } = await claudeDesk(
      [
        { calls: [["Bash", { command: "cd dir" }]] },
        { calls: [["Bash", { command: "echo one > made" }]] },
        { calls: [["Write", { file_path: "written", content: "two" }]] },
        { text: "Done" },
      ],
      { verdict: () => "allow" },
    );
    const dir = resolve(folder, "dir");
    await mkdir(dir, { recursive: true });
    await writeFile(resolve(dir, "written"), "one");
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    const asks = said.filter((it) => it.kind === "asks");
    expect(asks).toMatchObject([
      { callId: "toolu_2", folder: dir },
      // The file is the one in that folder too.
      { callId: "toolu_3", folder: dir, stamp: expect.not.stringMatching("absent") as unknown },
    ]);
    expect(await readFile(resolve(dir, "made"), "utf8")).toBe("one\n");
  });

  it("gives the model a long result of Runhall whole", async () => {
    const value = "0123456789".repeat(20_000) + "zebra";
    const { turn, api } = await claudeDesk(
      [{ calls: [["mcp__runhall__search_pages", { query: "a" }]] }, { text: "Done" }],
      { found: () => Promise.resolve({ type: "text", value }) },
    );
    expect(await turn().outcome).toBeNull();
    expect(JSON.stringify(api.asked[1]?.messages)).toContain(value);
  });

  it("asks about a file outside of its folder", async () => {
    const outside = resolve(import.meta.dirname, "../../src/harnesses/claude/index.ts");
    const { turn } = await claudeDesk([
      { calls: [["Read", { file_path: outside }]] },
      { calls: [["Bash", { command: "cat " + outside }]] },
      { text: "Done" },
    ]);
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(parts(said).filter(([kind]) => kind === "asks")).toHaveLength(2);
    expect(parts(said).filter(([kind]) => kind === "did")).toEqual([]);
  });
});

const failing = (message: string, status = 400, type = "invalid_request_error"): Answer => ({
  status,
  error: { type, message },
});
const limited = (rest: Record<string, string>) => ({
  "anthropic-ratelimit-unified-status": "rejected",
  "anthropic-ratelimit-unified-reset": "1900000000",
  "anthropic-ratelimit-unified-representative-claim": "five_hour",
  ...rest,
});

const paid = limited({
  "anthropic-ratelimit-unified-overage-status": "allowed",
  "anthropic-ratelimit-unified-overage-in-use": "true",
});
/** With the limit in full, Claude Code writes words of its own over those of the refusal. */
const onlyWords = { "anthropic-ratelimit-unified-status": "allowed", "x-should-retry": "false" };

describe("the end of a turn", { timeout: 40_000 }, () => {
  it("does not wait for the first word of Claude Code when Runhall wants it to end", async () => {
    const { turn } = await claudeDesk([]);
    const { spawn } = childProcess;
    onTestFinished(() => {
      vi.restoreAllMocks();
      syncBuiltinESMExports();
    });
    const silent = vi
      .spyOn(childProcess, "spawn")
      .mockImplementation((_command, _args, options) => spawn("/bin/sleep", ["60"], options));
    syncBuiltinESMExports();
    expect(await turn({}, true).outcome).toEqual({ kind: "failed", reason: "retry" });
    expect(silent).toHaveBeenCalled();
  });

  const resetsAt = "2030-03-17T17:46:40.000Z";
  const plan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };
  it.concurrent.for<[string, Answer, object, settings?: object]>([
    [
      "a sign-in that ran out",
      failing("invalid x-api-key", 401, "authentication_error"),
      { kind: "refused", reason: "signed_out" },
    ],
    [
      "a refusal as an app of someone else",
      failing("Third-party apps now draw from your extra usage, not your plan limits."),
      { kind: "refused", reason: "third_party" },
    ],
    [
      "the same refusal with the status of a limit",
      {
        ...failing(
          "Third-party apps now draw from your extra usage, not your plan limits.",
          429,
          "rate_limit_error",
        ),
        headers: onlyWords,
      },
      { kind: "refused", reason: "third_party" },
      plan,
    ],
    [
      "a used up plan",
      { ...failing("Over your limit.", 429, "rate_limit_error"), headers: limited({}) },
      { kind: "refused", reason: "limit", resetsAt },
      plan,
    ],
    [
      "credit that is used up",
      failing("Your credit balance is too low to access the Anthropic API."),
      { kind: "refused", reason: "limit", resetsAt: null },
    ],
    [
      "a thread that is too long",
      failing("prompt is too long: 210000 tokens > 200000 maximum"),
      { kind: "failed", reason: "too_long" },
    ],
    [
      "an unknown model",
      failing("model: sonnet", 404, "not_found_error"),
      { kind: "failed", reason: "failed" },
    ],
  ])("says why after %s", async ([, answer, part, settings = {}], { onTestFinished: finished }) => {
    const { turn } = await claudeDesk(() => answer, { settings, finished });
    const { steps, outcome } = turn();
    expect(await outcome).toMatchObject(part);
    expect(steps()).toEqual([]);
  });

  it.concurrent.for<[string, [string, object], number]>([
    ["a command", ["Bash", { command: "ls" }], 1],
    ["a tool of Runhall", ["mcp__runhall__search_pages", { query: "a" }], 0],
    ["a search for tools", ["ToolSearch", { query: "select:WebFetch" }], 0],
  ])(
    "makes no request after one that cost more than the plan and calls %s",
    async ([, call, ran], { onTestFinished: finished }) => {
      const { turn, api } = await claudeDesk(() => ({ calls: [call], headers: paid }), {
        settings: plan,
        finished,
      });
      const { said, outcome } = turn();
      expect(await outcome).toEqual({
        kind: "refused",
        reason: "extra_usage",
        resetsAt,
        isOver: true,
      });
      expect(api.asked).toHaveLength(1);
      // Runhall hears of it before the calls of this answer have ended.
      const told = said.filter(({ kind }) => kind === "refused" || kind === "did");
      expect(told.map(({ kind }) => kind)).toEqual(["refused", ...Array<string>(ran).fill("did")]);
    },
  );

  it("ends with a finished answer that cost more than the plan, and says so", async () => {
    const { turn, api } = await claudeDesk(() => ({ text: "Paid", headers: paid }), {
      settings: plan,
    });
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(said.filter(({ kind }) => kind !== "draft")).toMatchObject([
      { kind: "refused", reason: "extra_usage", resetsAt, isOver: false },
      { kind: "step", text: "Paid", isLast: true, session: expect.any(String) as unknown },
    ]);
    expect(api.asked).toHaveLength(1);
  });

  it("does not take an answer for finished that was cut off when it cost more than the plan", async () => {
    const { turn, api } = await claudeDesk(
      () => ({ text: "The first", isCut: true, headers: paid, until: sleep(1000) }),
      { settings: plan },
    );
    const { steps, outcome } = turn();
    expect(await outcome).toMatchObject({ kind: "refused", reason: "extra_usage", isOver: true });
    expect(steps()).toMatchObject([{ text: "The first", isLast: false, session: null }]);
    // Claude Code goes on with such an answer by itself. Only the request already on its way is left.
    expect(api.asked.length).toBeLessThanOrEqual(2);
  });
});
