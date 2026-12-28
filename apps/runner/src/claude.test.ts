import childProcess from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { MAC, macCall } from "@company/shared";
import type { TurnBegin, TurnPart } from "@company/shared";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { startAnthropic } from "../test/anthropic.ts";
import type { Answer, Asked } from "../test/anthropic.ts";
import { claudeHost } from "../test/claude.ts";
import { claude, DISALLOWED, LOWEST_VERSION } from "./claude.ts";
import { isHarnessFailure } from "./harness.ts";
import type { TurnIO } from "./harness.ts";

// The real Claude Code against a stand-in for Anthropic's API.
type Verdict = "allow" | "deny";
type Said = TurnPart | { kind: "draft"; text: string };

const searchTool = {
  name: "search_pages",
  description: "Finds pages",
  inputSchema: {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
  },
};

async function desk(
  script: Array<Answer> | ((asked: Asked) => Answer),
  {
    settings = {},
    env = {},
    verdict = () => "deny",
    found = (callId) => Promise.resolve({ type: "text", value: "Found " + callId }),
    finished = onTestFinished,
  }: {
    settings?: object;
    env?: Record<string, string>;
    verdict?: (callId: string) => Verdict | Promise<Verdict>;
    found?: TurnIO["result"];
    /** Of the test itself where several run at the same time. */
    finished?: typeof onTestFinished;
  } = {},
) {
  const home = await realpath(await mkdtemp(resolve(tmpdir(), "runhall-claude-")));
  const answers = typeof script === "function" ? null : [...script];
  const api = await startAnthropic((asked) =>
    typeof script === "function"
      ? script(asked)
      : (answers?.shift() ?? { text: "Nothing is left in the script." }),
  );
  finished(async () => {
    api.stop();
    await rm(home, { recursive: true, force: true, maxRetries: 5 });
  });
  const host = await claudeHost(home, api.url, settings);
  const harness = claude({ ...host, env: { ...host.env, ...env } }, home);
  const conversationId = randomUUID();
  const begin: TurnBegin = {
    conversationId,
    harness: "claude",
    model: "sonnet",
    instructions: "Be kind.",
    prompt: [{ role: "user", content: [{ type: "text", text: "/help me with @notes" }] }],
    tools: [searchTool],
    own: true,
    resume: null,
  };
  /** Runs a turn. Runhall answers its calls at once. */
  function turn(change: Partial<TurnBegin> = {}) {
    const said: Array<Said> = [];
    const stop = new AbortController();
    const untilStop = () =>
      new Promise<never>((_, fail) => {
        stop.signal.addEventListener("abort", () => {
          fail(new Error("Over"));
        });
      });
    const io: TurnIO = {
      signal: stop.signal,
      draft: (text) => said.push({ kind: "draft", text }),
      step: (step) => said.push({ kind: "step", ...step }),
      did: (did) => said.push({ kind: "did", ...did }),
      refused: (refusal) => said.push({ kind: "refused", ...refusal, isOver: false }),
      result: (callId) => Promise.race([found(callId), untilStop()]),
      ask: async (asks) => {
        said.push({ kind: "asks", ...asks });
        const isAllowed =
          (await Promise.race([Promise.resolve(verdict(asks.callId)), untilStop()])) === "allow";
        return { callId: asks.callId, isAllowed, message: isAllowed ? "" : "It waits." };
      },
    };
    const outcome = harness.run({ ...begin, ...change }, io).then(
      () => null,
      (error: unknown) => (isHarnessFailure(error) ? error.part : error),
    );
    const steps = () => said.flatMap((it) => (it.kind === "step" ? [it] : []));
    return { said, steps, outcome, stop };
  }
  const folder = resolve(home, "threads", conversationId);
  return { home, folder, api, harness, begin, turn };
}

const forever = () => Promise.withResolvers<never>().promise;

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
    const { harness, api } = await desk([]);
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

  it("says no key in the name of a model", async () => {
    const { harness } = await desk([], {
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
    const helped = await desk([{ text: "Hello" }], {
      settings: { env: {}, apiKeyHelper: "echo helped" },
    });
    expect(await helped.harness.report()).toMatchObject({ state: "ready", pays: "api_key" });
    const { harness } = await desk([], { settings: { env: {} } });
    expect(await harness.report()).toEqual({ state: "signed_out", harness: "claude" });
  });

  it("takes nothing but the sign-in from the settings of its person", async () => {
    const { turn, api, home } = await desk(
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
    const { turn, api, home, harness } = await desk([{ text: "Hello" }]);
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
    const { turn, api } = await desk([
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

  it("asks about a change, and not about a look into its folder", async () => {
    const { turn, folder, api } = await desk(
      [
        { calls: [["Bash", { command: "ls" }]] },
        {
          calls: [
            ["mcp__runhall__search_pages", { query: "a" }],
            ["Write", { file_path: "notes.md", content: "Mine" }],
          ],
        },
        { text: "It waits" },
      ],
      {},
    );
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(parts(said)).toEqual([
      ["", MAC],
      ["did", "toolu_1", "done"],
      ["", "search_pages", MAC],
      ["asks", "toolu_3"],
      ["It waits"],
    ]);
    const call = macCall.parse(JSON.parse(steps()[1]?.calls[1]?.input ?? ""));
    expect(call).toMatchObject({ tool: "Write", input: { content: "Mine" }, isMasked: false });
    expect(said).toContainEqual(
      expect.objectContaining({ kind: "asks", callId: "toolu_3", stamp: "absent", folder: null }),
    );
    expect(existsSync(resolve(folder, "notes.md"))).toBe(false);
    expect(JSON.stringify(api.asked.at(-1)?.messages)).toContain("It waits.");
  });

  it("does an allowed call once, and none whose file changed while it was asked about", async () => {
    let file = "";
    const { turn, folder } = await desk(
      [
        { calls: [["Bash", { command: "echo one >> log.txt" }]] },
        { calls: [["Write", { file_path: "log.txt", content: "two" }]] },
        { text: "Done" },
      ],
      {
        verdict: async (callId): Promise<Verdict> => {
          if (callId === "toolu_2") {
            await writeFile(file, "someone else\n");
          }
          return "allow";
        },
      },
    );
    file = resolve(folder, "log.txt");
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(parts(said)).toEqual([
      ["", MAC],
      ["asks", "toolu_1"],
      ["did", "toolu_1", "done"],
      ["", MAC],
      ["asks", "toolu_2"],
      ["did", "toolu_2", "not_run"],
      ["Done"],
    ]);
    expect(await readFile(file, "utf8")).toBe("someone else\n");
  });

  it("says in which folder a call runs after the model went to another one", async () => {
    const { turn, folder } = await desk(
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
    const { turn, api } = await desk(
      [{ calls: [["mcp__runhall__search_pages", { query: "a" }]] }, { text: "Done" }],
      { found: () => Promise.resolve({ type: "text", value }) },
    );
    expect(await turn().outcome).toBeNull();
    expect(JSON.stringify(api.asked[1]?.messages)).toContain(value);
  });

  it("asks about a file outside of its folder", async () => {
    const outside = resolve(import.meta.dirname, "claude.ts");
    const { turn } = await desk([
      { calls: [["Read", { file_path: outside }]] },
      { calls: [["Bash", { command: "cat " + outside }]] },
      { text: "Done" },
    ]);
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(parts(said).filter(([kind]) => kind === "asks")).toHaveLength(2);
    expect(parts(said).filter(([kind]) => kind === "did")).toEqual([]);
  });

  it("goes on with its session, also twice from the same place, or gets the whole thread", async () => {
    const { turn, api, begin, home } = await desk([
      { text: "It is May." },
      { text: "Yes" },
      { text: "Yes again" },
      { text: "From the thread" },
    ]);
    const first = turn();
    expect(await first.outcome).toBeNull();
    const session = first.steps()[0]?.session ?? "";
    const prompt = [
      ...begin.prompt,
      { role: "assistant", content: [{ type: "text", text: "It is May." }] },
      { role: "user", content: [{ type: "text", text: "Sure?" }] },
    ];
    const again = { prompt, resume: { session, from: 2 } };
    expect(await turn(again).outcome).toBeNull();
    expect(await turn(again).outcome).toBeNull();
    for (const asked of api.asked.slice(1)) {
      const roles = asked.messages.flatMap(({ role }) => (role === "system" ? [] : [role]));
      expect(roles).toEqual(["user", "assistant", "user"]);
      expect(JSON.stringify(asked.messages)).not.toContain("<history>");
    }
    await rm(resolve(home, ".claude/projects"), { recursive: true });
    expect(await turn(again).outcome).toBeNull();
    const whole = JSON.stringify(api.asked.at(-1)?.messages);
    expect(whole).toContain("<history>");
    expect(whole).toContain("It is May.");
    expect(whole).toContain("Sure?");
  });

  it("works with the tools of Runhall alone, beside the next turn, and leaves nothing behind", async () => {
    const answered = Promise.withResolvers<void>();
    const { turn, api, home } = await desk((asked) =>
      asked.tools.some(({ name }) => name === "Bash")
        ? { text: "Meanwhile" }
        : JSON.stringify(asked.messages).includes("Found ")
          ? { text: "Nothing to save." }
          : { calls: [["mcp__runhall__search_pages", { query: "a" }]], until: answered.promise },
    );
    const alone = turn({ own: false });
    await expect.poll(() => api.asked.length).toBe(1);
    const saved = () => readdir(resolve(home, ".claude/projects")).catch(() => []);
    expect(await saved()).toEqual([]);
    expect(await turn().outcome).toBeNull();
    const before = await saved();
    expect(before).toHaveLength(1);
    answered.resolve();
    expect(await alone.outcome).toBeNull();
    // Claude Code also names a placeholder that no model can call.
    const offered = api.asked[0]?.tools.filter((it) => it["defer_loading"] !== true) ?? [];
    expect(offered.map(({ name }) => name)).toEqual(["mcp__runhall__search_pages"]);
    expect(alone.steps().at(-1)).toMatchObject({
      text: "Nothing to save.",
      isLast: true,
      session: null,
    });
    expect(await saved()).toEqual(before);
  });

  it("has no tool at all without those of Runhall", async () => {
    const { turn, api } = await desk([{ text: "A summary" }]);
    expect(await turn({ own: false, tools: [] }).outcome).toBeNull();
    expect(api.asked[0]?.tools).toEqual([]);
  });
});

const pieces = (text: string) => text.match(/[\s\S]{1,9}/gu) ?? [];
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

describe("what leaves the computer", { timeout: 30_000 }, () => {
  const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
  const PEM = `-----BEGIN RSA PRIVATE KEY-----\nMIIEow${"x".repeat(80)}\nQmFz${"y".repeat(80)}\n-----END RSA PRIVATE KEY-----`;

  it("has no key in a draft, an answer, a call or a result", async () => {
    const { turn, folder } = await desk([
      {
        text: pieces(`The key is ${KEY} and\n${PEM}\nThat is all.`),
        calls: [
          ["mcp__runhall__search_pages", { query: PEM }],
          ["Write", { file_path: "key", content: PEM }],
        ],
      },
      { calls: [["Read", { file_path: "key.pem" }]] },
      { text: "Done" },
    ]);
    const { said, steps, outcome } = turn();
    await vi.waitFor(() => writeFile(resolve(folder, "key.pem"), `${PEM}\n${KEY}\nThe rest`));
    expect(await outcome).toBeNull();
    const all = JSON.stringify(said);
    for (const secret of ["MIIEow", "QmFz", "xxxx", "yyyy", "abcdefghijkl", "BEGIN RSA"]) {
      expect(all).not.toContain(secret);
    }
    const text = steps()[0]?.text ?? "";
    expect(text).toBe("The key is [masked] and\n[masked]\nThat is all.");
    for (const draft of said) {
      expect(draft.kind !== "draft" || text.startsWith(draft.text)).toBe(true);
    }
    expect(all).toContain("The rest");
  });

  it("has the code for a tool of Runhall and in an answer just as Claude wrote it", async () => {
    const query = [
      'token = os.environ["MY_TOKEN"]',
      "const password = await getPassword();",
      'export API_KEY="$(cat key)"',
    ].join("\n");
    const { turn } = await desk([
      { calls: [["mcp__runhall__search_pages", { query, pageToken: "abcdefghijkl" }]] },
      { text: pieces(query) },
    ]);
    const { steps, outcome } = turn();
    expect(await outcome).toBeNull();
    const input = JSON.stringify({ query, pageToken: "abcdefghijkl" });
    expect(steps()).toMatchObject([{ calls: [{ input }] }, { text: query }]);
  });

  it("has at most 8 KB of a call and of its result, and tells two long calls apart", async () => {
    const long = "ä".repeat(10_000);
    const write = (end: string): Answer => ({
      calls: [["Write", { file_path: "long.txt", content: long + end }]],
    });
    const { turn, folder } = await desk([
      write("1"),
      write("2"),
      write("2"),
      { calls: [["Bash", { command: "cat big.txt" }]] },
      { text: "Done" },
    ]);
    const { said, steps, outcome } = turn();
    await vi.waitFor(() => writeFile(resolve(folder, "big.txt"), long));
    expect(await outcome).toBeNull();
    const calls = steps()
      .slice(0, 3)
      .map(({ calls: [call] }) => macCall.parse(JSON.parse(call?.input ?? "")));
    expect(calls.map(({ isCut }) => isCut)).toEqual([true, true, true]);
    const shas = said.flatMap((it) => (it.kind === "asks" ? [it.sha] : []));
    expect([shas.length, new Set(shas).size]).toEqual([3, 2]);
    expect(Buffer.byteLength(JSON.stringify(calls[0]))).toBeLessThan(8 * 1024 + 500);
    const result = said.find((it) => it.kind === "did");
    expect(result?.text).toMatch(/^ä+\n\[Cut here\. It has 20,000 bytes in all\.\]$/u);
    expect(Buffer.byteLength(result?.text ?? "")).toBeLessThan(8 * 1024 + 100);
  });
});

describe("the end of a turn", { timeout: 40_000 }, () => {
  it("ends a command when someone presses Stop", async () => {
    const { turn, folder } = await desk(
      [{ calls: [["Bash", { command: "echo $$ > pid && sleep 5 && touch marker" }]] }],
      { verdict: () => "allow" },
    );
    const { stop, outcome } = turn();
    const pid = await vi.waitFor(
      async () => Number((await readFile(resolve(folder, "pid"), "utf8")).trim() || "none"),
      { timeout: 15_000 },
    );
    expect(pid).toBeGreaterThan(1);
    stop.abort();
    await outcome;
    expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    await sleep(6000);
    expect(existsSync(resolve(folder, "marker"))).toBe(false);
  });

  // One that ends at once can be over before the runner looks, and then nobody knows its group.
  it("ends what a command of a moment left behind in the background", async () => {
    const { turn, folder } = await desk(
      [
        {
          calls: [
            [
              "Bash",
              { command: "(sleep 20 && touch marker) >/dev/null 2>&1 & echo $! > pid; sleep 1" },
            ],
          ],
        },
        { calls: [["mcp__runhall__search_pages", { query: "zebra" }]] },
      ],
      { verdict: () => "allow", found: forever },
    );
    const { steps, stop, outcome } = turn();
    await vi.waitFor(() => expect(steps()).toHaveLength(2), { timeout: 20_000 });
    const pid = Number((await readFile(resolve(folder, "pid"), "utf8")).trim());
    expect(process.kill(pid, 0)).toBe(true);
    stop.abort();
    await outcome;
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow("ESRCH"));
  });

  it.concurrent.for([0, 50, 150, 400, 800])(
    "asks the model nothing after Stop in its first %i ms",
    async (delay, { onTestFinished: finished }) => {
      const { turn, api } = await desk(() => ({ calls: [["Bash", { command: "ls" }]] }), {
        finished,
      });
      const { stop, outcome } = turn();
      await sleep(delay);
      stop.abort();
      const before = api.asked.length;
      await outcome;
      await sleep(3000);
      // A request can be on its way at that moment.
      expect(api.asked.length).toBeLessThanOrEqual(before + 1);
    },
  );

  it("asks the model nothing after Stop at the first word of Claude Code", async () => {
    const { turn, api } = await desk(() => ({ text: "Done" }));
    const { spawn } = childProcess;
    onTestFinished(() => {
      vi.restoreAllMocks();
      syncBuiltinESMExports();
    });
    let stop = new AbortController();
    vi.spyOn(childProcess, "spawn").mockImplementation((...given: Parameters<typeof spawn>) => {
      const child = spawn(...given);
      if (given[0].endsWith("/claude")) {
        child.stdout?.once("data", () => {
          stop.abort();
        });
      }
      return child;
    });
    syncBuiltinESMExports();
    // It would not get as far every time.
    for (let at = 0; at < 5; at += 1) {
      const now = turn();
      ({ stop } = now);
      await now.outcome;
      expect(stop.signal.aborted).toBe(true);
    }
    expect(api.asked).toEqual([]);
  });

  it("asks the model nothing more when someone presses Stop while a call waits", async () => {
    for (const [call, last] of [
      [["Write", { file_path: "a.txt", content: "x" }], "asks"],
      [["mcp__runhall__search_pages", { query: "zebra" }], "step"],
    ] satisfies Array<[[string, object], string]>) {
      const { turn, folder, api } = await desk([{ calls: [call] }], {
        verdict: forever,
        found: forever,
      });
      const { said, stop, outcome } = turn();
      await vi.waitFor(() => expect(said.at(-1)?.kind).toBe(last), { timeout: 15_000 });
      stop.abort();
      await outcome;
      expect(existsSync(resolve(folder, "a.txt"))).toBe(false);
      expect(api.asked).toHaveLength(1);
    }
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
    const { turn } = await desk(() => answer, { settings, finished });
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
      const { turn, api } = await desk(() => ({ calls: [call], headers: paid }), {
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

  it("stops after the first answer that cost more than the plan", async () => {
    const { turn, api } = await desk(() => ({ text: "Paid", headers: paid }), { settings: plan });
    const { steps, outcome } = turn();
    expect(await outcome).toEqual({
      kind: "refused",
      reason: "extra_usage",
      resetsAt,
      isOver: true,
    });
    expect(steps()).toMatchObject([{ text: "Paid", isLast: false, session: null }]);
    expect(api.asked).toHaveLength(1);
  });
});
