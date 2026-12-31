import childProcess from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { macCall } from "@company/shared";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { replaceLogin, signedIn } from "../codex.ts";
import { BEATS, beatsIn, costOf, forever, harnesses, heard, onPlan } from "../desk.ts";
import type { Act, Same, Verdict } from "../desk.ts";
import { startOpenAi } from "../openai.ts";
import { changeLogin, loginFilesIn } from "../../src/chatgpt/login.ts";
import { keyIn } from "../../src/device/folder.ts";

const pieces = (text: string) => text.match(/[\s\S]{1,9}/gu) ?? [];

// A person may notice no difference between the coding tools, so each case runs with both.
describe.each(Object.entries(harnesses))("%s", { timeout: 40_000 }, (name, desk) => {
  it("sends its answers and calls, and brings the results of Runhall back", async () => {
    const { turn, api } = await desk([
      { text: ["I look ", "for it."], acts: [{ search: "a" }, { search: "b" }] },
      { text: "Done", tokens: { input: 7, output: 3 } },
    ]);
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual([
      "I look for it.",
      "calls search_pages",
      "calls search_pages",
      "Done",
    ]);
    const calls = steps().flatMap((step) => step.calls);
    expect(calls.map(({ input }) => input)).toEqual(['{"query":"a"}', '{"query":"b"}']);
    expect(costOf(steps())).toEqual([17, 8]);
    expect(steps().map(({ isLast, session }) => isLast && typeof session === "string")).toEqual(
      steps().map((_, at) => at === steps().length - 1),
    );
    // What someone wrote is no command of the coding tool.
    const [first, last] = [JSON.stringify(api.asked[0]), JSON.stringify(api.asked.at(-1))];
    expect(first).toContain("/help me with @notes");
    expect(first).toContain("Be kind.");
    for (const { callId } of calls) {
      expect(last).toContain("Found " + callId);
    }
  });

  it("asks about a change, and not about a look into its folder", async () => {
    const { turn, folder, api } = await desk([
      { acts: [{ run: "ls" }] },
      { acts: [{ search: "a" }, { write: "notes.md", content: "Mine" }] },
      { text: "It waits" },
    ]);
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual([
      "calls mac",
      "done",
      "calls search_pages",
      "calls mac",
      "asks",
      "It waits",
    ]);
    const input = steps().flatMap(({ calls }) => calls)[2]?.input ?? "";
    expect(macCall.parse(JSON.parse(input))).toMatchObject({ isMasked: false, isCut: false });
    expect(input).toContain("Mine");
    expect(said).toContainEqual(expect.objectContaining({ kind: "asks", folder: null }));
    expect(existsSync(resolve(folder, "notes.md"))).toBe(false);
    expect(JSON.stringify(api.asked.at(-1))).toContain("It waits.");
  });

  it("does an allowed call once, and none whose file changed while it was asked about", async () => {
    let asked = 0;
    let folder = "";
    const opened = await desk(
      [
        { acts: [{ run: "echo one >> log.txt", writes: ["."] }] },
        { acts: [{ write: "log.txt", content: "two" }] },
        { text: "Done" },
      ],
      {
        verdict: async (): Promise<Verdict> => {
          asked += 1;
          if (asked === 2) {
            await appendFile(resolve(folder, "log.txt"), "someone else\n");
          }
          return "allow";
        },
      },
    );
    ({ folder } = opened);
    const { said, outcome } = opened.turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual([
      "calls mac",
      "asks",
      "done",
      "calls mac",
      "asks",
      "not_run",
      "Done",
    ]);
    expect(await readFile(resolve(folder, "log.txt"), "utf8")).toBe("one\nsomeone else\n");
  });

  it("asks about a file outside of its folder", async () => {
    const outside = resolve(import.meta.dirname, "../../src/harnesses/claude/index.ts");
    const { turn } = await desk([
      { acts: [{ run: "cat " + outside, reads: [outside] }] },
      { text: "Done" },
    ]);
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(heard(said)).toEqual(["calls mac", "asks", "Done"]);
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
    for (const asked of api.asked.slice(1).map((it) => JSON.stringify(it))) {
      expect(asked.match(/It is May\./gu)).toHaveLength(1);
      expect(asked.match(/Sure\?/gu)).toHaveLength(1);
      expect(asked).not.toContain("<history>");
    }
    await rm(resolve(home, name === "claude" ? ".claude/projects" : "codex/sessions"), {
      recursive: true,
    });
    expect(await turn(again).outcome).toBeNull();
    const whole = JSON.stringify(api.asked.at(-1));
    expect(whole).toContain("<history>");
    expect(whole).toContain("It is May.");
    expect(whole).toContain("Sure?");
  });

  it("works with the tools of Runhall alone, beside the next turn, and leaves nothing behind", async () => {
    const answered = Promise.withResolvers<void>();
    const { turn, api, home, folder } = await desk([
      { acts: [{ search: "a" }], until: answered.promise },
      { text: "Meanwhile" },
      { text: "Nothing to save." },
    ]);
    const saved = async () => {
      const all = await readdir(resolve(home, name === "claude" ? ".claude/projects" : "codex"), {
        recursive: true,
      }).catch(() => []);
      return all.filter((it) => it.endsWith(".jsonl"));
    };
    const alone = turn({ own: false });
    await expect.poll(() => api.asked.length, { timeout: 15_000 }).toBe(1);
    expect(existsSync(folder)).toBe(false);
    expect(await turn().outcome).toBeNull();
    const before = await saved();
    expect(before).toHaveLength(1);
    answered.resolve();
    expect(await alone.outcome).toBeNull();
    const offered = JSON.stringify(api.asked[0]).matchAll(/"name":"(\w+)","description"/gu);
    expect([...offered].map(([, tool]) => tool)).toEqual(
      // Claude Code also names a placeholder that no model can call, and Codex a group for all of them.
      name === "claude"
        ? ["DeferredToolPlaceholder", "mcp__runhall__search_pages"]
        : ["functions", "search_pages"],
    );
    expect(heard(alone.said)).toEqual(["calls search_pages", "Nothing to save."]);
    expect(alone.steps().at(-1)).toMatchObject({ isLast: true, session: null });
    expect(await saved()).toEqual(before);
  });

  it("has no tool at all without those of Runhall", async () => {
    const { turn, api } = await desk([{ text: "A summary" }]);
    expect(await turn({ own: false, tools: [] }).outcome).toBeNull();
    expect(JSON.stringify(api.asked[0])).not.toMatch(/search_pages|exec_command|"(?:exec|Bash)"/u);
  });

  const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
  const PEM = `-----BEGIN RSA PRIVATE KEY-----\nMIIEow${"x".repeat(80)}\nQmFz${"y".repeat(80)}\n-----END RSA PRIVATE KEY-----`;

  it("sends nothing that signs this computer in, whatever has it", async () => {
    const answers: Array<Same> = [];
    const { turn, folder, home } = await desk(() => answers.shift() ?? { text: "Done" });
    if (name === "claude") {
      const openAi = await startOpenAi(() => ({}));
      onTestFinished(openAi.stop);
      await signedIn(home, openAi);
    }
    const key = "device-" + "0f3b".repeat(8);
    const idToken = "id-" + "0f3b".repeat(8);
    await writeFile(keyIn(home), JSON.stringify({ origin: "https://runhall.example", key }));
    const tokens = await changeLogin(home, (now) =>
      Promise.resolve({ next: now && { ...now, idToken }, result: now?.tokens }),
    );
    const secrets = [key, idToken, tokens?.access ?? "", tokens?.refresh ?? ""];
    const all = secrets.join(" ");
    answers.push(
      { acts: [{ run: "cat copy.txt" }] },
      { text: pieces(`It says ${all} there.`), acts: [{ search: all }, { run: `echo ${all}` }] },
    );
    await mkdir(folder, { recursive: true });
    await writeFile(resolve(folder, "copy.txt"), all);
    const { said, outcome } = turn();
    expect(await outcome).toBeNull();
    const told = JSON.stringify(said);
    expect(told).toContain("It says [masked] [masked] [masked] [masked] there.");
    for (const secret of secrets) {
      expect(secret.length).toBeGreaterThan(30);
      expect(told).not.toContain(secret.slice(0, 20));
    }
  });

  it("goes on beside a login to ChatGPT that nobody can read, and keeps nothing of it", async () => {
    const { harness, turn, home } = await desk([{ text: "Done." }]);
    replaceLogin(home, `{"token":an-older-LEAK-token"}`);
    const { state } = await harness.report();
    expect(state).toBe(name === "codex" ? "signed_out" : "ready");
    const { outcome } = turn();
    expect(await outcome).toEqual(
      name === "codex"
        ? { kind: "refused", reason: "signed_out", resetsAt: null, isOver: true }
        : null,
    );
    expect(await readFile(loginFilesIn(home)[0] ?? "", "latin1")).not.toContain("LEAK");
  });

  it.each(["before its first word", "between two answers"])(
    "sends no login that was renewed %s, whatever has it",
    async (when) => {
      const isFirst = when === "before its first word";
      /** Every one that there was. */
      const known = new Set<string>();
      const all = () => {
        openAi.refresh.forEach((it) => known.add(it));
        return `It says ${[...known].join(" ")} there.`;
      };
      /** The next request of Codex renews it in a process of its own. */
      const renew = async () => {
        openAi.access.clear();
        if (name === "claude") {
          await signedIn(home, openAi);
        }
      };
      const answers: Array<() => Same> = [
        () => ({
          acts: [{ search: "a" }],
          ...(isFirst && name === "claude" && { until: renew() }),
        }),
        () => ({
          text: pieces(all()),
          acts: [{ run: `echo "${all()}"` }, { write: "a.txt", content: all() }],
        }),
        () => ({ text: pieces(all()) }),
      ];
      const { turn, home, ...own } = await desk(() => answers.shift()?.() ?? {}, {
        verdict: () => "allow",
        found: async () => {
          await (isFirst || renew());
          return { type: "text", value: "Found" };
        },
      });
      const openAi = "signIn" in own.api ? own.api : await startOpenAi(() => ({}));
      onTestFinished(openAi.stop);
      // Someone signs in only once the runner is there.
      await signedIn(home, openAi);
      all();
      if (isFirst && name === "codex") {
        await renew();
      }
      const { said, outcome } = turn();
      expect(await outcome).toBeNull();
      expect(known.size).toBeGreaterThan(1);
      const told = JSON.stringify(said);
      expect(told).toContain("[masked] there.");
      expect(told).toContain("a.txt");
      expect(told).not.toContain("LEAK");
    },
  );

  it("says what an answer cost, also when its provider refuses the next one", async () => {
    const { turn } = await desk(
      [
        { acts: [{ search: "a" }], tokens: { input: 40, output: 6 } },
        // Claude Code can ask more than once.
        ...Array.from({ length: 20 }, (): Same => ({ refuses: "limit" })),
      ],
      { settings: onPlan },
    );
    const { said, steps, usages, outcome } = turn();
    expect(await outcome).toMatchObject({ kind: "refused", reason: "limit" });
    expect(costOf(steps())).toEqual([40, 6]);
    expect(usages.at(-1)).toMatchObject([{ input: 40, output: 6 }]);
    // Nobody reads on after that.
    expect(said.findLastIndex(({ kind }) => kind === "step")).toBeLessThan(
      said.findIndex(({ kind }) => kind === "refused"),
    );
  });

  it("says what each turn used of the plan, and never the same twice", async () => {
    const { turn, begin, api } = await desk(
      [
        {
          acts: [{ search: "a" }, { search: "b" }],
          tokens: { input: 100, cacheRead: 30, cacheWrite: 20, output: 5 },
        },
        { text: "Done", tokens: { input: 7, cacheRead: 150, output: 3 } },
        // Two answers can use exactly the same.
        { acts: [{ search: "c" }], tokens: { input: 9, cacheRead: 160, output: 2 } },
        { text: "Again", tokens: { input: 9, cacheRead: 160, output: 2 } },
      ],
      { settings: onPlan },
    );
    const first = turn();
    expect(await first.outcome).toBeNull();
    // The coding tool says the whole name of a model that the turn named in short.
    const model = api.asked[0]?.model;
    expect(first.usages[0]).toEqual([]);
    expect(first.usages.at(-1)).toEqual([
      { model, input: 107, cacheRead: 180, cacheWrite: 20, cacheWriteHour: 0, output: 8 },
    ]);
    expect(costOf(first.steps())).toEqual([307, 8]);
    // What the session used before is no part of a turn that goes on with it.
    const second = turn({
      resume: { session: first.steps().at(-1)?.session ?? "", from: begin.prompt.length - 1 },
    });
    expect(await second.outcome).toBeNull();
    expect(second.usages.at(-1)).toEqual([
      { model, input: 18, cacheRead: 320, cacheWrite: 0, cacheWriteHour: 0, output: 4 },
    ]);
  });

  it("still says what an answer used when its call was stopped", async () => {
    const { turn, folder } = await desk(
      [{ acts: [{ run: BEATS, writes: ["."] }], tokens: { input: 40, output: 6 } }],
      { settings: onPlan, verdict: () => "allow" },
    );
    const { usages, outcome, stop } = turn();
    await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("goes on"), 20_000);
    stop.abort();
    await outcome;
    expect(usages.at(-1)).toMatchObject([{ input: 40, output: 6 }]);
  });

  it("sends no key in a draft, an answer, a call or a result", async () => {
    const { turn, folder } = await desk([
      {
        text: pieces(`The key is ${KEY} and\n${PEM}\nThat is all.`),
        acts: [{ search: PEM }, { write: "key", content: PEM }],
      },
      { acts: [{ run: "cat key.pem" }] },
      { text: "Done" },
    ]);
    await mkdir(folder, { recursive: true });
    await writeFile(resolve(folder, "key.pem"), `${PEM}\n${KEY}\nThe rest`);
    const { said, steps, outcome } = turn();
    expect(await outcome).toBeNull();
    const all = JSON.stringify(said);
    for (const secret of ["MIIEow", "QmFz", "xxxx", "yyyy", "abcdefghijkl", "BEGIN RSA"]) {
      expect(all).not.toContain(secret);
    }
    const text = steps()[0]?.text ?? "";
    expect(text).toBe("The key is [masked] and\n[masked]\nThat is all.");
    for (const draft of said) {
      expect(draft.kind !== "draft" || [text, "Done"].some((it) => it.startsWith(draft.text))).toBe(
        true,
      );
    }
    expect(all).toContain("The rest");
  });

  it("sends the code for a tool of Runhall and in an answer just as the model wrote it", async () => {
    const query = [
      'token = os.environ["MY_TOKEN"]',
      "const password = await getPassword();",
      'export API_KEY="$(cat key)"',
    ].join("\n");
    const { turn } = await desk([{ acts: [{ search: query }] }, { text: pieces(query) }]);
    const { steps, outcome } = turn();
    expect(await outcome).toBeNull();
    expect(steps()).toMatchObject([
      { calls: [{ input: JSON.stringify({ query }) }] },
      { text: query },
    ]);
  });

  it("sends at most 8 KB of a call and of its result, and tells two long calls apart", async () => {
    const long = "ä".repeat(10_000);
    const write = (end: string): Same => ({ acts: [{ write: "long.txt", content: long + end }] });
    const { turn, folder } = await desk([
      write("1"),
      write("2"),
      write("2"),
      { acts: [{ run: "cat big.txt" }] },
      { text: "Done" },
    ]);
    await mkdir(folder, { recursive: true });
    await writeFile(resolve(folder, "big.txt"), long);
    const { said, steps, outcome } = turn();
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

  it("ends a command when someone presses Stop", async () => {
    const { turn, folder } = await desk([{ acts: [{ run: BEATS, writes: ["."] }] }], {
      verdict: () => "allow",
    });
    const { stop, outcome } = turn();
    await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("goes on"), {
      timeout: 15_000,
    });
    stop.abort();
    await outcome;
    expect(await beatsIn(folder)).toBe("over");
  });

  // One that ends at once can be over before the runner looks, and then nobody knows its group.
  it("ends what a command of a moment left behind in the background", async () => {
    const run = `(${BEATS}) >/dev/null 2>&1 & sleep 1`;
    const { turn, folder } = await desk(
      [{ acts: [{ run, writes: ["."] }] }, { acts: [{ search: "zebra" }] }],
      { verdict: () => "allow", found: forever },
    );
    const { steps, stop, outcome } = turn();
    await vi.waitFor(() => expect(steps()).toHaveLength(2), { timeout: 20_000 });
    // Codex ends it by itself.
    expect(await beatsIn(folder)).toBe(name === "codex" ? "over" : "goes on");
    stop.abort();
    await outcome;
    await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("over"), { timeout: 10_000 });
  });

  it("asks the model nothing after Stop at the first word of the coding tool", async () => {
    const { turn, api } = await desk(() => ({ text: "Done" }));
    const { spawn } = childProcess;
    onTestFinished(() => {
      vi.restoreAllMocks();
      syncBuiltinESMExports();
    });
    let stop = new AbortController();
    vi.spyOn(childProcess, "spawn").mockImplementation((...given: Parameters<typeof spawn>) => {
      const child = spawn(...given);
      if (/\/(?:claude|codex)$/u.test(given[0])) {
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

  it.concurrent.for([0, 50, 150, 400, 800])(
    "asks the model nothing after Stop in its first %i ms",
    async (delay, { onTestFinished: finished }) => {
      const { turn, api } = await desk(() => ({ acts: [{ run: "ls" }] }), { finished });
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

  it("ends an answer that Runhall wanted to end before it began", async () => {
    const { turn } = await desk([{ text: "It takes long", until: forever() }]);
    const { steps, outcome } = turn({}, true);
    expect(await outcome).toEqual({ kind: "failed", reason: "retry" });
    expect(steps().some(({ isLast }) => isLast)).toBe(false);
  });

  it("does nothing when someone presses Stop just after Allow", async () => {
    let stop = new AbortController();
    const { turn, folder } = await desk([{ acts: [{ write: "a.txt", content: "x" }] }], {
      verdict: () => {
        queueMicrotask(() => {
          stop.abort();
        });
        return "allow";
      },
    });
    const now = turn();
    ({ stop } = now);
    await now.outcome;
    await sleep(500);
    expect(existsSync(resolve(folder, "a.txt"))).toBe(false);
  });

  it.concurrent.for<[Act, string]>([
    [{ write: "a.txt", content: "x" }, "asks"],
    [{ search: "zebra" }, "step"],
  ])(
    "asks the model nothing more when someone presses Stop while a call waits: %o",
    async ([act, last], { onTestFinished: finished }) => {
      const { turn, folder, api } = await desk([{ acts: [act] }], {
        verdict: forever,
        found: forever,
        finished,
      });
      const { said, stop, outcome } = turn();
      await vi.waitFor(() => expect(said.at(-1)?.kind).toBe(last), { timeout: 15_000 });
      stop.abort();
      await outcome;
      expect(existsSync(resolve(folder, "a.txt"))).toBe(false);
      expect(api.asked).toHaveLength(1);
    },
  );

  it.concurrent.for<[Act, string]>([
    [{ search: "zebra" }, "step"],
    [{ write: "a.txt", content: "x" }, "asks"],
  ])(
    "asks the model nothing more when Stop comes together with the answer to a call: %o",
    async ([act, last], { onTestFinished: finished }) => {
      const answer = Promise.withResolvers<void>();
      const { turn, api } = await desk([{ acts: [act] }], {
        verdict: () => answer.promise.then(() => "deny"),
        found: () => answer.promise.then(() => ({ type: "text", value: "Found" })),
        finished,
      });
      const { said, stop, outcome } = turn();
      await vi.waitFor(() => expect(said.at(-1)?.kind).toBe(last), { timeout: 15_000 });
      answer.resolve();
      // What waits for the answer has it now, and goes on after this line.
      await answer.promise;
      stop.abort();
      await outcome;
      await sleep(500);
      expect(api.asked).toHaveLength(1);
    },
  );
});
