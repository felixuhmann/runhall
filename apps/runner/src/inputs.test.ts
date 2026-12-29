import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it, vi } from "vite-plus/test";
import { claudeDesk, costOf, forever, harnesses, onPlan } from "../test/desk.ts";
import type { Answer } from "../test/anthropic.ts";
import type { Said } from "../test/desk.ts";
import { JPEG } from "../test/picture.ts";

const PAID = {
  "anthropic-ratelimit-unified-status": "allowed",
  "anthropic-ratelimit-unified-overage-in-use": "true",
};
const words = (position: number, text: string) => ({ position, text });
const shown = (tool: string, jpeg: string | null) => ({
  picture: { about: `Picture from ${tool}.`, jpeg },
});

/** How often each request of the model has each of these. */
const timesIn = (asked: Array<unknown>, ...parts: Array<string>) =>
  asked.map((it) => parts.map((part) => JSON.stringify(it).split(part).length - 1));
const readBy = (said: Array<Said>) =>
  said.flatMap((it) => (it.kind === "step" ? [[it.text, it.through]] : []));

// A person may notice no difference between the coding tools, so each case runs with both.
describe.each(Object.entries(harnesses))("%s", { timeout: 40_000 }, (name, desk) => {
  it("reads what someone writes during a call before it goes on, and a session keeps it once", async () => {
    const script = [{ acts: [{ search: "a" }] }];
    const { turn, api, begin } = await desk(() => script.shift() ?? { text: "Blue it is." }, {
      found: async () => {
        await first.give(words(12, "Use blue"));
        // Neither a command nor the name of a file.
        await first.give(words(14, "/clear @notes"));
        await first.give(words(15, "Use blue"));
        return { type: "text", value: "Found" };
      },
    });
    const first = turn();
    expect(await first.outcome).toBeNull();
    const read = readBy(first.said);
    expect([read[0], read.at(-1)]).toEqual([
      ["", 0],
      ["Blue it is.", 15],
    ]);
    // Codex can ask its model once for each of them.
    const requests = timesIn(api.asked, "Use blue", "/clear @notes");
    expect([requests[0], requests.at(-1)]).toEqual([
      [0, 0],
      [2, 1],
    ]);
    expect(requests.length).toBeLessThanOrEqual(name === "claude" ? 2 : 4);
    const session = first.steps().at(-1)?.session ?? "";
    const prompt = [...begin.prompt, { role: "user", content: [{ type: "text", text: "Sure?" }] }];
    expect(await turn({ prompt, resume: { session, from: 1 } }).outcome).toBeNull();
    expect(timesIn(api.asked.slice(requests.length), "Use blue", "/clear @notes", "Sure?")).toEqual(
      [[2, 1, 1]],
    );
  });

  it("reads what someone writes while a command runs or waits to be allowed", async () => {
    for (const during of ["ask", "run"]) {
      const script = [{ acts: [{ run: "touch began; sleep 2; echo end", writes: ["."] }] }];
      const { turn, api, folder } = await desk(() => script.shift() ?? { text: "Blue it is." }, {
        verdict: async () => {
          await (during === "ask" && one.give(words(12, "Use blue")));
          return "allow" as const;
        },
      });
      const one = turn();
      if (during === "run") {
        await vi.waitFor(() => access(resolve(folder, "began")), 20_000);
        await one.give(words(12, "Use blue"));
      }
      expect(await one.outcome).toBeNull();
      expect(readBy(one.said)).toEqual([
        ["", 0],
        ["Blue it is.", 12],
      ]);
      expect(one.said).toContainEqual(expect.objectContaining({ kind: "did", status: "done" }));
      expect(timesIn(api.asked, "Use blue").at(-1)).toEqual([1]);
    }
  });

  it("finishes its answer when someone writes during it, and reads that with its next call", async () => {
    const written = Promise.withResolvers<void>();
    const { turn, api } = await desk(
      [
        { text: ["Red ", "it ", "is."], acts: [{ search: "a" }], until: written.promise },
        { text: "Blue it is." },
      ],
      { found: () => Promise.resolve({ type: "text", value: "Found" }) },
    );
    const { said, outcome, give } = turn();
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ kind: "draft", text: "Red it " }), 20_000);
    await give(words(12, "Use blue"));
    await sleep(300);
    written.resolve();
    expect(await outcome).toBeNull();
    expect(readBy(said).filter(([text]) => text)).toEqual([
      ["Red it is.", 0],
      ["Blue it is.", 12],
    ]);
    expect(timesIn(api.asked, "Use blue")[0]).toEqual([0]);
    expect(timesIn(api.asked, "Use blue").at(-1)).toEqual([1]);
  });

  it("finishes its last answer when someone writes during it, and loses nothing", async () => {
    const written = Promise.withResolvers<void>();
    let asked = 0;
    const { turn, api } = await desk(() => {
      asked += 1;
      return asked === 1
        ? { text: ["Red ", "it ", "is."], until: written.promise }
        : { text: "Blue it is." };
    });
    const { said, steps, outcome, give } = turn();
    await vi.waitFor(() => expect(said.at(-1)).toEqual({ kind: "draft", text: "Red it " }), 20_000);
    await give(words(12, "Use blue"));
    await sleep(300);
    written.resolve();
    expect(await outcome).toBeNull();
    // Claude Code goes on with it by itself. Codex ends, and the next turn begins with it.
    const goesOn = name === "claude";
    expect(readBy(said)).toEqual([["Red it is.", 0], ...(goesOn ? [["Blue it is.", 12]] : [])]);
    expect(steps().at(-1)).toMatchObject({ isLast: true, session: expect.any(String) });
    expect(timesIn(api.asked, "Use blue")).toEqual(goesOn ? [[0], [1]] : [[0]]);
  });

  it("counts each request that a message leads to once in what the turn used", async () => {
    let asked = 0;
    const { turn, api } = await desk(
      () => {
        asked += 1;
        const tokens = { input: 10 ** asked, cacheRead: 3, output: 1 };
        return asked === 1 ? { acts: [{ search: "a" }], tokens } : { text: "Blue it is.", tokens };
      },
      {
        settings: onPlan,
        found: async () => {
          await one.give(words(12, "Use blue"));
          return { type: "text", value: "Found" };
        },
      },
    );
    const one = turn();
    expect(await one.outcome).toBeNull();
    const { input = 0, cacheRead = 0, output = 0 } = one.usages.at(-1)?.[0] ?? {};
    // A digit for each request. Codex does not say what an answer used that it broke off.
    expect(String(input)).toMatch(name === "claude" ? /^110$/u : /^1[01]*10$/u);
    expect(String(input)).toHaveLength(api.asked.length + 1);
    expect(costOf(one.steps())).toEqual([input + cacheRead, output]);
  });

  it("reads nothing that comes after its turn, and its session does not know it", async () => {
    const { turn, api, begin } = await desk([{ text: "Red it is." }, { text: "Yes." }]);
    const { said, steps, outcome, give } = turn();
    expect(await outcome).toBeNull();
    await give(words(12, "Use blue"));
    await sleep(500);
    expect(readBy(said)).toEqual([["Red it is.", 0]]);
    expect(api.asked).toHaveLength(1);
    const session = steps().at(-1)?.session ?? "";
    const prompt = [...begin.prompt, { role: "user", content: [{ type: "text", text: "Sure?" }] }];
    expect(await turn({ prompt, resume: { session, from: 1 } }).outcome).toBeNull();
    expect(timesIn(api.asked.slice(1), "Use blue", "Sure?")).toEqual([[0, 1]]);
  });

  it("has a message once, however close it comes to the end of the answer", async () => {
    for (const delay of [0, 5, 10, 20, 40, 80]) {
      const answered = Promise.withResolvers<void>();
      let asked = 0;
      const { turn, api, begin } = await desk(() => {
        asked += 1;
        setTimeout(answered.resolve, delay);
        return { text: `Answer ${asked}.` };
      });
      const { said, steps, outcome, give } = turn();
      await answered.promise;
      await give(words(12, "Use blue"));
      expect(await outcome).toBeNull();
      const isRead = timesIn(api.asked, "Use blue").map(([times]) => times === 1);
      expect(readBy(said)).toEqual(isRead.map((is, at) => [`Answer ${at + 1}.`, is ? 12 : 0]));
      // As the next turn begins: after what the last answer had not read, or with everything.
      const { through = 0, session } = steps().at(-1) ?? {};
      const answer = { role: "assistant", content: [{ type: "text", text: "An answer." }] };
      const message = { role: "user", content: [{ type: "text", text: "Use blue" }] };
      const later = { role: "user", content: [{ type: "text", text: "Sure?" }] };
      const before = through === 12 ? [message, answer, later] : [answer, message];
      const prompt = [...begin.prompt, ...before];
      const from = prompt.lastIndexOf(answer) + 1;
      const next = { prompt, resume: session ? { session, from } : null };
      expect(await turn(next).outcome).toBeNull();
      expect(timesIn(api.asked, "Use blue").at(-1)).toEqual([1]);
    }
  });

  it.each(["a call", "an answer"])(
    "asks the model nothing more when Stop comes while a message waits during %s",
    async (during) => {
      const isAsked = Promise.withResolvers<void>();
      const { turn, api } = await desk(
        () => {
          isAsked.resolve();
          return during === "a call"
            ? { acts: [{ search: "a" }] }
            : { text: "Red", until: forever() };
        },
        { found: forever },
      );
      const { steps, stop, outcome, give } = turn();
      await isAsked.promise;
      const calls = during === "a call" ? 1 : 0;
      await vi.waitFor(() => expect(steps()).toHaveLength(calls), { timeout: 15_000 });
      await give(words(12, "Use blue"));
      await give(words(13, "Or green"));
      await sleep(300);
      stop.abort();
      await outcome;
      await sleep(3000);
      expect(api.asked).toHaveLength(1);
    },
  );

  it("shows its model a picture with the result of the call, and those that a turn begins with", async () => {
    const { turn, api, begin } = await desk(
      [{ acts: [{ search: "a" }] }, { text: "I see it." }, { text: "Still there." }],
      {
        found: async () => {
          await first.give(shown("screen_look", JPEG));
          return { type: "text", value: "Desktop picture kept" };
        },
      },
    );
    const pictures = [shown("browser_look", JPEG).picture, shown("screen_act", null).picture];
    const first = turn({ pictures });
    expect(await first.outcome).toBeNull();
    const kind = name === "claude" ? '"type":"image"' : '"type":"input_image"';
    const about = ["browser_look", "screen_act", "screen_look"].map((it) => `Picture from ${it}.`);
    expect(timesIn(api.asked, ...about, kind)).toEqual([
      [1, 1, 0, 1],
      [1, 1, 1, 2],
    ]);
    // It is no message.
    expect(readBy(first.said)).toEqual([
      ["", 0],
      ["I see it.", 0],
    ]);
    const session = first.steps().at(-1)?.session ?? "";
    const again = { prompt: [...begin.prompt, ...begin.prompt], resume: { session, from: 1 } };
    // As large as one can be.
    const bytes = Buffer.concat([Buffer.from(JPEG, "base64"), Buffer.alloc(4 * 1024 * 1024 - 620)]);
    const large = shown("screen_look", bytes.toString("base64")).picture;
    expect(await turn({ ...again, pictures: [large] }).outcome).toBeNull();
    expect(timesIn(api.asked.slice(2), kind)).toEqual([[3]]);
  });
});

it.concurrent.for<[string, Answer]>([
  ["a call", { calls: [["mcp__runhall__search_pages", { query: "a" }]] }],
  ["an answer", { text: "Red it is." }],
])(
  "asks the model of Claude nothing about a message once its plan costs extra during %s",
  async ([, answer], { onTestFinished: finished }) => {
    const writing = Promise.withResolvers<void>();
    const { turn, api } = await claudeDesk(
      () => ({ ...answer, headers: PAID, until: writing.promise }),
      {
        settings: { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } },
        finished,
      },
    );
    const { outcome, said, give } = turn();
    await vi.waitFor(() => expect(api.asked).toHaveLength(1), { timeout: 15_000 });
    await give(words(12, "Use blue"));
    writing.resolve();
    expect(await outcome).toMatchObject({ kind: "refused", reason: "extra_usage", isOver: true });
    expect(readBy(said)).toEqual([[answer.text ?? "", 0]]);
    await sleep(2000);
    expect(api.asked).toHaveLength(1);
  },
);
