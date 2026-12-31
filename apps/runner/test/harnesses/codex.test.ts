import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { CLOCK, macCall } from "@company/shared";
import { describe, expect, it, vi } from "vite-plus/test";
import { changeLogin, loginFilesIn } from "../../src/chatgpt/login.ts";
import { signOut } from "../../src/chatgpt/tokens.ts";
import { programIn } from "../../src/device/folder.ts";
import { counting } from "../../src/harnesses/codex/transcript.ts";
import { savingLate, signedIn } from "../codex.ts";
import { BEATS, beatsIn, codexDesk, costOf, command, heard, patch, script } from "../desk.ts";
import type { Verdict } from "../desk.ts";
import type { OpenAiAnswer } from "../openai.ts";

// The real Codex against a stand-in for OpenAI. What is the same as with Claude Code is in
// both.test.ts.
const allow = () => "allow" as const;
/** The consent goes first when someone switches it off. */
const switchedOff = (home: string) =>
  changeLogin(home, (now) => {
    const next = now && { ...now, accounts: { "user-1": { consentedAt: null } } };
    return Promise.resolve({ next, result: undefined });
  });
const search = (query: string) => `tools.search_pages(${JSON.stringify({ query })})`;

describe("what Codex is here", { timeout: 30_000 }, () => {
  it("offers the models of the plan, also with a new token, until nobody is signed in", async () => {
    const { harness, api } = await codexDesk([]);
    const ready = {
      state: "ready",
      harness: "codex",
      pays: "plan",
      plan: null,
      limits: null,
      models: [{ name: "gpt-6.2-sol", title: "GPT-6.2 Sol", contextWindow: null }],
    };
    expect(await harness.report()).toEqual(ready);
    api.access.clear();
    expect(await harness.report()).toEqual(ready);
    api.access.clear();
    api.refresh.clear();
    expect(await harness.report()).toEqual({ state: "signed_out", harness: "codex" });
    expect(api.asked).toEqual([]);
  });

  it("is ready without models while OpenAI does not list them, and asks again", async () => {
    const { harness, api } = await codexDesk([]);
    for (const status of [403, 429, 503]) {
      api.list.status = status;
      expect(await harness.report()).toMatchObject({ state: "ready", models: [] });
    }
    api.list.status = 200;
    expect(await harness.report()).toMatchObject({ models: [{ name: "gpt-6.2-sol" }] });
  });

  it("offers no list of another account, and keeps its own while OpenAI does not answer", async () => {
    const { harness, api, home } = await codexDesk([]);
    const listed = { state: "ready", models: [{ name: "gpt-6.2-sol" }] };
    expect(await harness.report()).toMatchObject(listed);
    api.list.status = 503;
    expect(await harness.report()).toMatchObject(listed);
    await signedIn(home, api, "user-2");
    expect(await harness.report()).toMatchObject({ state: "ready", models: [] });
    // Someone signs in while OpenAI still answers for the account before.
    api.list.status = 200;
    api.list.until = async () => {
      await signedIn(home, api, "user-3");
      api.list.status = 503;
    };
    expect(await harness.report()).toMatchObject({ state: "ready", models: [] });
  });

  it("says when it is not there or too old", async () => {
    const { harness, home } = await codexDesk([]);
    const program = resolve(home, "bin/codex");
    await rm(program);
    expect(await harness.report()).toEqual({ state: "missing", harness: "codex" });
    await writeFile(program, "#!/bin/sh\necho codex-cli 0.179.4\n", { mode: 0o755 });
    expect(await harness.report()).toMatchObject({ state: "outdated", version: "0.179.4" });
  });

  // A new version can bring a tool that has to be looked at here.
  it("has the tools that this was made for, and nothing that its person set up", async () => {
    const { turn, api, home, folder } = await codexDesk([{ text: "Hello" }]);
    for (const [path, text] of [
      [".codex/AGENTS.md", "zebra"],
      [".codex/config.toml", 'developer_instructions = "zebra"'],
      [".agents/skills/stripes/SKILL.md", "---\nname: stripes\ndescription: zebra\n---\nzebra"],
      [resolve(folder, "AGENTS.md"), "zebra"],
    ] as const) {
      await mkdir(resolve(home, path, ".."), { recursive: true });
      await writeFile(resolve(home, path), text);
    }
    expect(await turn().outcome).toBeNull();
    const offered = JSON.stringify(api.asked[0]);
    expect(offered).not.toContain("zebra");
    const names = [...offered.matchAll(/### `(\w+)`/gu)].map(([, name]) => name);
    expect(new Set(names)).toEqual(
      new Set([
        "apply_patch",
        "clock__curr_time",
        "exec_command",
        "list_mcp_resource_templates",
        "list_mcp_resources",
        "read_mcp_resource",
        "search_pages",
        "view_image",
        "write_stdin",
      ]),
    );
  });
});

describe("the calls of Codex", { timeout: 30_000 }, () => {
  it("are waited for, also when one takes long", async () => {
    const { turn, api } = await codexDesk([
      {
        code: [
          `const { session_id } = await ${command("sleep 2; echo end", { yield_time_ms: 300 })};`,
          'text(await tools.write_stdin({ session_id, chars: "", yield_time_ms: 5000 }));',
        ].join("\n"),
      },
      { text: "Done" },
    ]);
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual(["calls mac", "done", "Done"]);
    // Otherwise the model could answer after ten seconds, while its calls still run.
    expect(JSON.stringify(api.asked[0])).toContain("still running. Defaults to 600000 ms");
  });

  it.each([
    { phase: "final_answer" as const, before: "" },
    // It could also have been about the call, so these words come twice.
    { phase: null, before: "All is done." },
  ])("can begin after the last answer, which still ends the turn: $phase", async (it) => {
    const called = Promise.withResolvers<void>();
    const { turn, folder } = await codexDesk(
      [
        {
          code: [
            '// @exec: {"yield_time_ms": 300}',
            script(command("while [ ! -e go ]; do sleep 0.1; done"), search("late")),
          ].join("\n"),
        },
        { text: "All is done.", phase: it.phase, lingers: called.promise },
      ],
      {
        found: () => {
          called.resolve();
          return Promise.resolve({ type: "text", value: "Found" });
        },
      },
    );
    const { said, steps, outcome } = turn();
    await vi.waitFor(() => expect(said.at(-1)).toMatchObject({ text: "All is " }), {
      timeout: 15_000,
    });
    await writeFile(resolve(folder, "go"), "");
    expect(await outcome).toBeNull();
    expect(steps().map(({ text, calls }) => [text, calls[0]?.tool])).toEqual([
      ["", "mac"],
      [it.before, "search_pages"],
      ["All is done.", undefined],
    ]);
  });

  it.each(["commentary", null] as const)(
    "leave no answer when the model says nothing after them: %s",
    async (phase) => {
      const { turn } = await codexDesk([
        { text: "Checking the build now.", phase, code: script(command("exit 1")) },
        {},
      ]);
      const { steps, outcome } = turn();
      expect(await outcome).toMatchObject({ kind: "failed", reason: "failed" });
      expect(steps().map(({ text, isLast }) => [text, isLast])).toContainEqual([
        "Checking the build now.",
        false,
      ]);
      expect(steps().some(({ isLast }) => isLast)).toBe(false);
    },
  );

  it("come one after the other, also those that it makes at the same time", async () => {
    const all = [
      command("echo one >> log.txt", { writes: ["."] }),
      search("a"),
      command("cat other.txt"),
      search("b"),
    ];
    const { turn, folder, api } = await codexDesk(
      [
        { text: "All at once.", code: `text(JSON.stringify(await Promise.all([${all.join()}])))` },
        { text: "Done" },
      ],
      { verdict: allow },
    );
    await mkdir(folder, { recursive: true });
    await writeFile(resolve(folder, "other.txt"), "other");
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    const told = heard(said);
    expect(told.filter((it) => it === "calls mac")).toHaveLength(2);
    expect(told.filter((it) => it === "calls search_pages")).toHaveLength(2);
    expect(steps().every(({ calls }) => calls.length <= 1)).toBe(true);
    // Runhall ends a call on this computer before it reads the next step.
    expect(told.join()).toMatch(
      /^All at once\.(?:,calls mac(?:,asks)?,done|,calls search_pages){4},Done$/u,
    );
    expect(await readFile(resolve(folder, "log.txt"), "utf8")).toBe("one\n");
    expect(JSON.stringify(api.asked.at(-1)?.input).match(/Found exec-/gu)).toHaveLength(2);
  });

  it("change nothing and read nothing elsewhere without asking", async () => {
    const outside = resolve(import.meta.dirname, "../../src/harnesses/claude/index.ts");
    const shared = `/private/tmp/runhall-test-${process.pid}`;
    const { turn, folder } = await codexDesk([
      {
        code: script(
          command("echo one > made.txt"),
          command("cat " + outside),
          command("echo one > " + shared),
        ),
      },
      { text: "Done" },
    ]);
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual([
      "calls mac",
      "failed",
      "calls mac",
      "failed",
      "calls mac",
      "failed",
      "Done",
    ]);
    expect(existsSync(resolve(folder, "made.txt"))).toBe(false);
    expect(existsSync(shared)).toBe(false);
  });

  it("show what they ask for, and another place or more files is another call", async () => {
    const { turn, folder } = await codexDesk([
      ...[
        command('echo it\'s "$HOME"; cat a', { reads: ["/etc/a"], writes: ["b"] }),
        command("cat a", { reads: ["/etc/a"] }),
        command("cat a", { reads: ["/etc/a"], justification: "Other words" }),
        command("cat a", { reads: ["/etc/b"] }),
        command("cat a", { reads: ["/etc/a"], workdir: "dir" }),
        command("cat a", { sandbox_permissions: "require_escalated", justification: "All" }),
        // The note about a refusal lets the model answer while its script goes on.
      ].map((one) => ({ code: script(one) })),
      { text: "Done" },
    ]);
    await mkdir(resolve(folder, "dir"), { recursive: true });
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    const asks = said.filter((it) => it.kind === "asks");
    expect(asks).toHaveLength(6);
    const [, first, same, ...others] = asks.map(({ sha }) => sha);
    expect(same).toBe(first);
    expect(new Set([first, ...others]).size).toBe(4);
    expect(asks[4]).toMatchObject({ folder: resolve(folder, "dir") });
    const inputs = steps().flatMap(({ calls }) =>
      calls.map(({ input }) => macCall.parse(JSON.parse(input)).input),
    );
    expect(inputs[0]).toEqual({
      command: 'echo it\'s "$HOME"; cat a',
      description: "The test needs it",
      read: "/etc/a",
      write: "b",
    });
    expect(inputs[5]).toMatchObject({ access: "Everything that you can reach yourself" });
  });

  it("change several files at once, and none when one of them changed meanwhile", async () => {
    const both = patch(
      "*** Update File: one",
      "@@",
      "-old",
      "+new",
      "*** Update File: two",
      "*** Move to: three",
      "@@",
      "-old",
      "+new",
      "*** Delete File: four",
    );
    let changes: (() => Promise<void>) | null = null;
    const { turn, folder } = await codexDesk(
      [{ code: script(both) }, { code: script(both) }, { text: "Done" }],
      {
        verdict: async (): Promise<Verdict> => {
          await changes?.();
          changes = null;
          return "allow";
        },
      },
    );
    const file = (name: string) => resolve(folder, name);
    await mkdir(folder, { recursive: true });
    for (const name of ["one", "two", "four"]) {
      await writeFile(file(name), "old\n");
    }
    changes = () => writeFile(file("four"), "someone else\n");
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual([
      "calls mac",
      "asks",
      "not_run",
      "calls mac",
      "asks",
      "done",
      "Done",
    ]);
    expect(await readFile(file("one"), "utf8")).toBe("new\n");
    expect(await readFile(file("three"), "utf8")).toBe("new\n");
    expect([existsSync(file("two")), existsSync(file("four"))]).toEqual([false, false]);
    const input = macCall.parse(JSON.parse(steps()[0]?.calls[0]?.input ?? "")).input;
    expect(input).toMatchObject({
      changes: expect.arrayContaining([
        {
          change: "update",
          file_path: "two",
          moved_to: "three",
          diff: "@@ -1 +1 @@\n-old\n+new\n",
        },
        { change: "delete", file_path: "four", diff: "old\n" },
      ]) as unknown,
    });
  });

  it("name a search of OpenAI and a picture that Codex looked at", async () => {
    const { turn, folder } = await codexDesk([
      { searched: "the weather", code: script('tools.view_image({ path: "dot.png" })') },
      { text: "Done" },
    ]);
    await mkdir(folder, { recursive: true });
    await writeFile(
      resolve(folder, "dot.png"),
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    );
    const { steps, outcome } = turn();
    expect(await outcome).toBeNull();
    const calls = steps().flatMap((step) =>
      step.calls.map(({ input }) => macCall.parse(JSON.parse(input))),
    );
    expect(calls).toMatchObject([
      { tool: "web_search", input: { query: "the weather" } },
      { tool: "view_image", input: { file_path: "dot.png" } },
    ]);
  });

  it("end with the turn when they still run", async () => {
    const { turn, folder } = await codexDesk(
      [
        { code: script(command(BEATS, { writes: ["."], yield_time_ms: 300 })) },
        { text: "It runs" },
      ],
      { verdict: allow },
    );
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual(["calls mac", "asks", "failed", "It runs"]);
    expect(await beatsIn(folder)).toBe("over");
  });

  // The real one asks again only for what is switched off here, so this one is not real.
  it("are allowed once, and not for what they ask later", async () => {
    const { turn, home, folder } = await codexDesk([], { verdict: allow });
    const program = resolve(home, "bin/codex");
    await rm(program);
    const real = resolve(import.meta.dirname, "../asks-twice.ts");
    await writeFile(program, `#!${process.execPath}\nimport("${real}");\n`, { mode: 0o755 });
    const { said, usages, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual(["calls mac", "asks", "done", "Done"]);
    // Its price is that of the model that answered.
    expect(usages.at(-1)).toMatchObject([{ model: "another", input: 10, output: 5 }]);
    expect(JSON.parse(await readFile(resolve(folder, "answers.json"), "utf8"))).toEqual({
      first: "accept",
      child: "decline",
      network: "decline",
      stdin: "decline",
      again: "decline",
    });
  });
});

const at = (time: string, rest = "Be kind.") => `${rest}\n\n${CLOCK}${time}.\n\nBye.`;

describe("the sign-in in a turn", { timeout: 30_000 }, () => {
  it("is out of reach for its commands, even for one that a person allows", async () => {
    let device = "";
    const everything = { sandbox_permissions: "require_escalated", justification: "All" };
    const { turn, home, api } = await codexDesk(
      () =>
        api.asked.length > 1
          ? { text: "Done" }
          : {
              code: script(
                command("env"),
                ...[...loginFilesIn(device).slice(0, 1), programIn(device)].flatMap((file) => [
                  command("base64 < " + file),
                  command("base64 < " + file, { reads: [file] }),
                  command("base64 < " + file, everything),
                ]),
                command(`${process.execPath} ${programIn(device)} token ${device} x`, {
                  reads: [device, process.execPath],
                }),
                patch(`*** Delete File: ${programIn(device)}`),
              ),
            },
      { verdict: allow },
    );
    device = home;
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said).filter((it) => it === "done")).toHaveLength(1);
    expect(JSON.stringify(said)).not.toContain("LEAK");
    expect(JSON.stringify(api.asked.map(({ input }) => input))).not.toContain("LEAK");
    expect(existsSync(programIn(device))).toBe(true);
    const { stdout } = await promisify(execFile)("grep", ["-rlE", "LEAK", home]);
    expect(stdout.trim().split("\n")).toEqual(loginFilesIn(home).slice(0, 1));
  });

  it("is renewed once when OpenAI refuses it, and the turn goes on", async () => {
    const { turn, api } = await codexDesk(() => {
      if (api.asked.length === 1) {
        api.access.clear();
        return { code: script(search("a")) };
      }
      return { text: "Done" };
    });
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual(["calls search_pages", "Done"]);
    expect(api.signIn.granted).toHaveLength(1);
    expect(new Set(api.asked.map(({ token }) => token)).size).toBe(2);
  });

  it("is renewed once, also when OpenAI takes longer than Codex waits by itself", async () => {
    const { turn, api, home, harness } = await codexDesk([{ text: "Done" }]);
    await changeLogin(home, (now) => {
      const next = now?.tokens ? { ...now, tokens: { ...now.tokens, expiresAt: 0 } } : now;
      return Promise.resolve({ next, result: undefined });
    });
    api.signIn.until = sleep(7000);
    expect(await turn().outcome).toBeNull();
    expect(api.signIn.granted).toHaveLength(1);
    expect(await harness.report()).toMatchObject({ state: "ready" });
  });

  it("goes on with a thread at another time, and begins anew with other instructions", async () => {
    const { turn, api, begin } = await codexDesk(() => ({ text: "It is May." }));
    const first = turn({ instructions: at("9:00") });
    expect(await first.outcome).toBeNull();
    const prompt = [
      ...begin.prompt,
      { role: "assistant", content: [{ type: "text", text: "It is May." }] },
      { role: "user", content: [{ type: "text", text: "Sure?" }] },
    ];
    const resume = { session: first.steps()[0]?.session ?? "", from: 2 };
    expect(await turn({ prompt, resume, instructions: at("10:30") }).outcome).toBeNull();
    const other = at("10:45", "Be brief.");
    expect(await turn({ prompt, resume, instructions: other }).outcome).toBeNull();
    const [, second, third] = api.asked.map(({ input }) => JSON.stringify(input));
    expect(second).not.toContain("<history>");
    expect(second).toContain("10:30");
    expect(third).toContain("<history>");
    expect(third).toContain("Be brief.");
    expect(third).not.toContain("Be kind.");
  });
});

const failing = (status: number, code: string, message = "No"): OpenAiAnswer => ({
  status,
  error: { code, message },
});
const tokens = (all: number) => ({
  inputTokens: all,
  cachedInputTokens: all / 2,
  cacheWriteInputTokens: all / 5,
  outputTokens: all / 10,
});

describe("what a turn cost", { timeout: 30_000 }, () => {
  it("counts each answer once, also when OpenAI does not say for one, and not those of before", async () => {
    const { turn } = await codexDesk([
      { code: script(search("a")), tokens: { input: 40, output: 6 } },
      { text: "Done", tokens: null },
      { text: "Again", tokens: { input: 7, output: 3 } },
    ]);
    const first = turn();
    expect(await first.outcome).toBeNull();
    expect(costOf(first.steps())).toEqual([40, 6]);
    const resume = { session: first.steps().at(-1)?.session ?? "", from: 0 };
    const second = turn({ resume });
    expect(await second.outcome).toBeNull();
    expect(costOf(second.steps())).toEqual([7, 3]);
  });

  it("counts nothing of before again when OpenAI does not say for the first answer", async () => {
    const { turn, home } = await codexDesk([
      { code: script(search("a")), tokens: { input: 40, output: 6 } },
      { text: "Done", tokens: { input: 50, output: 7 } },
      { text: "Again", tokens: null },
    ]);
    const first = turn();
    expect(await first.outcome).toBeNull();
    // The total of before can come together with the thread itself.
    const program = resolve(home, "bin/codex");
    const real = await realpath(program);
    const batches = resolve(import.meta.dirname, "../in-batches.ts");
    await rm(program);
    const shim = `#!/bin/sh\nexec "${process.execPath}" "${batches}" "${real}" "$@"\n`;
    await writeFile(program, shim, { mode: 0o755 });
    const second = turn({ resume: { session: first.steps().at(-1)?.session ?? "", from: 0 } });
    expect(await second.outcome).toBeNull();
    expect(costOf(second.steps())).toEqual([0, 0]);
  });

  it("begins to count anew when the total of the thread goes down", () => {
    const count = counting();
    const use = (total: number, last: number) =>
      count({ total: tokens(total), last: tokens(last) });
    expect([use(140, 40), use(140, 40), use(200, 60), use(50, 30), use(70, 20)]).toEqual(
      [40, 0, 60, 30, 20].map((all) => ({
        input: all * 0.3,
        cacheRead: all / 2,
        cacheWrite: all / 5,
        cacheWriteHour: 0,
        output: all / 10,
      })),
    );
  });
});

describe("the end of a turn", { timeout: 30_000 }, () => {
  it.concurrent.for<[string, OpenAiAnswer, object]>([
    [
      "a used up plan or too many requests",
      failing(429, "subscription_sharing_usage_limit_exceeded"),
      { kind: "refused", reason: "limit", resetsAt: null },
    ],
    [
      "an account that may not use its plan here",
      failing(403, "subscription_sharing_user_not_eligible"),
      { kind: "refused", reason: "third_party" },
    ],
    [
      "a thread that is too long",
      failing(400, "context_length_exceeded", "Your input exceeds the context window."),
      { kind: "failed", reason: "too_long" },
    ],
    ["a request that is wrong", failing(400, "invalid"), { kind: "failed", reason: "failed" }],
    ["trouble at OpenAI", failing(503, "overloaded"), { kind: "failed", reason: "retry" }],
    [
      "a used up plan that OpenAI names in its answer",
      { gaveUp: { code: "usage_limit_reached", message: "You have hit your limit." } },
      { kind: "failed", reason: "failed" },
    ],
    ["a lost connection", { text: "Half", isLost: true }, { kind: "failed", reason: "retry" }],
    [
      "a stream that breaks off",
      { text: "Half", isCut: true },
      { kind: "failed", reason: "retry" },
    ],
  ])(
    "says why after %s, and asks only once",
    async ([, answer, part], { onTestFinished: finished }) => {
      const { turn, api } = await codexDesk(() => answer, { finished });
      expect(await turn().outcome).toMatchObject(part);
      expect(api.asked).toHaveLength(1);
    },
  );

  it("comes when Codex says something that nobody understands", async () => {
    const { turn, home, api } = await codexDesk([]);
    const program = resolve(home, "bin/codex");
    await rm(program);
    await writeFile(program, "#!/bin/sh\necho Hello\nexec cat >/dev/null\n", { mode: 0o755 });
    expect(await turn().outcome).toEqual({ kind: "failed", reason: "retry" });
    expect(api.asked).toEqual([]);
  });

  it("says at once that the plan refuses while a command still runs, and what became of that", async () => {
    const { turn, folder, api } = await codexDesk(
      [
        { code: script(command(BEATS, { writes: ["."], yield_time_ms: 300 })) },
        failing(429, "subscription_sharing_usage_limit_exceeded"),
      ],
      { verdict: allow },
    );
    const { said, outcome } = turn();
    const limit = { kind: "refused", reason: "limit", resetsAt: null };
    expect(await outcome).toEqual({ ...limit, isOver: true });
    expect(said.filter(({ kind }) => kind === "refused" || kind === "did")).toMatchObject([
      { ...limit, isOver: false },
      { kind: "did", status: "failed" },
    ]);
    expect(api.asked).toHaveLength(2);
    expect(await beatsIn(folder)).toBe("over");
  });

  it("tells Codex nothing more once someone signed out", async () => {
    const answer = Promise.withResolvers<{ type: "text"; value: string }>();
    const { turn, api, harness, home } = await codexDesk([{ code: script(search("a")) }], {
      found: () => answer.promise,
    });
    const { said, steps, outcome } = turn();
    await vi.waitFor(() => expect(steps()).toHaveLength(1), { timeout: 15_000 });
    await signOut(home);
    await harness.report();
    // Runhall hears it before the turn is over.
    expect(said.at(-1)).toEqual({
      kind: "refused",
      reason: "signed_out",
      resetsAt: null,
      isOver: false,
    });
    answer.resolve({ type: "text", value: "Found" });
    expect(await outcome).toMatchObject({ kind: "refused", reason: "signed_out" });
    expect(api.asked).toHaveLength(1);
  });

  it.each([
    [
      "signed out",
      async (home: string) => {
        await signOut(home);
      },
    ],
    ["switched it off", switchedOff],
    [
      "signed in with another account",
      (home: string, api: Parameters<typeof signedIn>[1]) => signedIn(home, api, "user-2"),
    ],
  ])("hands Codex nothing once someone %s, before the runner notices", async (_, leave) => {
    const isFound = Promise.withResolvers<{ type: "text"; value: string }>();
    const touch = command("touch made", { writes: ["."] });
    const signedOut = { kind: "refused", reason: "signed_out", resetsAt: null };

    const ours = await codexDesk([{ code: script(search("a")) }], { found: () => isFound.promise });
    const waits = ours.turn();
    await vi.waitFor(() => expect(waits.steps()).toHaveLength(1), { timeout: 15_000 });
    await leave(ours.home, ours.api);
    isFound.resolve({ type: "text", value: "Found" });
    expect(await waits.outcome).toEqual({ ...signedOut, isOver: true });
    expect(waits.said.at(-1)).toEqual({ ...signedOut, isOver: false });
    expect(ours.api.asked).toHaveLength(1);

    for (const verdict of ["allow", "deny"] as const) {
      const isDecided = Promise.withResolvers<Verdict>();
      const own = await codexDesk([{ code: script(touch) }], { verdict: () => isDecided.promise });
      const asks = own.turn();
      await vi.waitFor(() => expect(heard(asks.said)).toContain("asks"), { timeout: 15_000 });
      await leave(own.home, own.api);
      isDecided.resolve(verdict);
      expect(await asks.outcome).toEqual({ ...signedOut, isOver: true });
      expect(heard(asks.said)).toEqual([
        "calls mac",
        "asks",
        ...(verdict === "allow" ? ["not_run"] : []),
      ]);
      expect(existsSync(resolve(own.folder, "made"))).toBe(false);
      expect(own.api.asked).toHaveLength(1);
    }
  });

  it("begins once while the login is saved and another process reads it", async () => {
    const { turn, api, home } = await codexDesk([{ text: "Done" }]);
    const { saved } = await savingLate(home);
    expect(await turn().outcome).toBeNull();
    expect(await saved).not.toBeNull();
    expect(api.asked).toHaveLength(1);
  });

  it("gives Codex no token of another account", async () => {
    const { turn, api, home } = await codexDesk(() => {
      if (api.asked.length > 1) {
        return { text: "Done" };
      }
      // Codex goes on after its own command without a word from here.
      api.access.clear();
      return { code: script(command("sleep 1")), until: signedIn(home, api, "user-2") };
    });
    const { outcome } = turn();
    expect(await outcome).toMatchObject({ kind: "refused", reason: "signed_out" });
    expect(api.asked).toHaveLength(1);
  });

  it("asks for a new sign-in when OpenAI refuses the old one", async () => {
    const { turn, api, harness } = await codexDesk([]);
    api.access.clear();
    api.signIn.refreshError = { status: 503, error: "server_error" };
    expect(await turn().outcome).toMatchObject({ kind: "failed", reason: "retry" });
    api.signIn.refreshError = { status: 400, error: "invalid_grant" };
    expect(await turn().outcome).toMatchObject({ kind: "refused", reason: "signed_out" });
    expect(await harness.report()).toMatchObject({ state: "signed_out" });
    // Plan use that is switched off in ChatGPT: a new token does not work either.
    const off = await codexDesk([]);
    off.api.access.clear();
    off.api.access.add = () => off.api.access;
    expect(await off.turn().outcome).toMatchObject({ kind: "refused", reason: "signed_out" });
  });
});
