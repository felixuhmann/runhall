import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import type { Conversation } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { claude } from "../../runner/src/claude.ts";
import { startAnthropic } from "../../runner/test/anthropic.ts";
import type { Answer } from "../../runner/test/anthropic.ts";
import { claudeHost } from "../../runner/test/claude.ts";
import { claudeDesk, claudeOn } from "./claude.ts";
import { goOnCompany, listen } from "./devices.ts";
import {
  outcome,
  pickModel,
  problem,
  read,
  say,
  stop,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Target } from "./harness.ts";

// The real Claude Code, API and worker against a stand-in for Anthropic's API.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

type Desk = Awaited<ReturnType<typeof claudeDesk>>;
const desk = (script: Array<Answer>, settings?: object) =>
  claudeDesk(script, { origin, ...(settings && { settings }) });

const readOffer: Answer = { calls: [["Read", { file_path: "offer.txt" }]] };
const change = (price: string): Answer => ({
  calls: [["Edit", { file_path: "offer.txt", old_string: "ten", new_string: price }]],
});
const bash = (command: string): Answer => ({ calls: [["Bash", { command }]] });
const text = (words: string): Answer => ({ text: words });

const plan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };
const error = (message: string): Answer => ({
  status: 400,
  error: { type: "invalid_request_error", message },
});
const usedUp: Answer = {
  status: 429,
  error: { type: "rate_limit_error", message: "Used up" },
  headers: {
    "anthropic-ratelimit-unified-status": "rejected",
    "anthropic-ratelimit-unified-reset": "1900000000",
    "anthropic-ratelimit-unified-representative-claim": "five_hour",
  },
};
const extra: Answer = {
  text: "Paid.",
  headers: {
    "anthropic-ratelimit-unified-status": "allowed",
    "anthropic-ratelimit-unified-reset": "1900000000",
    "anthropic-ratelimit-unified-overage-status": "allowed",
    "anthropic-ratelimit-unified-overage-in-use": "true",
  },
};

/** The names and ends of the cards, the oldest first. */
const ends = async ({ cards }: Desk, target: Target) =>
  (await cards(target)).map(({ title, state, mac }) => [title, state, mac]);
/** Waits until the run that a decision began is over. */
const untilAnswer = (it: Desk, target: Target, answer: string) =>
  vi.waitFor(
    async () => {
      const seen = await read(it.mira, target);
      expect([seen.run.status, textsOf(seen).at(-1)]).toEqual(["complete", answer]);
      return seen;
    },
    { timeout: 45_000, interval: 200 },
  );
const textsOf = ({ events }: Pick<Conversation, "events">) =>
  events.flatMap((event) => (event.kind === "step" ? [event.text] : []));
const eventsOf = async (target: Target, kind: string) =>
  (await stored(target.workspaceId)).log.filter(
    (event) => event.conversationId === target.conversationId && event.kind === kind,
  );
const EDIT = "On your Mac: Change offer.txt";

describe.concurrent("a change on the Mac", { timeout: 120_000 }, () => {
  it("happens once after Allow, and not at all after Don’t allow", async () => {
    const it = await desk([
      readOffer,
      change("nine"),
      text("It waits."),
      text("Then not."),
      change("nine"),
      text("It waits again."),
      change("nine"),
      text("Done."),
    ]);
    const { target, folder } = await it.newThread();
    const file = resolve(folder, "offer.txt");
    await writeFile(file, "ten euros");
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    expect(await ends(it, target)).toEqual([[EDIT, "open", "waiting"]]);
    const [card] = await it.cards(target);
    const params = { workspaceId: it.workspaceId, requestId: card?.id ?? "" };
    const { conversationId } = target;
    for (const more of [
      { allowance: "thread" as const, conversationId },
      { allowance: "always" as const },
    ]) {
      const longer = it.mira.call(endpoints.decide, params, { decision: "allow", ...more });
      expect(await outcome(longer)).toEqual(problem(400, "invalid"));
    }
    await it.decide(target, "decline");
    await untilAnswer(it, target, "Then not.");
    expect(await readFile(file, "utf8")).toBe("ten euros");
    expect(await eventsOf(target, "sent")).toEqual([]);

    await say(it.mira, target, "Do it after all");
    await untilAnswer(it, target, "It waits again.");
    await it.decide(target, "allow");
    const { events } = await untilAnswer(it, target, "Done.");
    expect(await readFile(file, "utf8")).toBe("nine euros");
    expect(await ends(it, target)).toEqual([
      [EDIT, "declined", "waiting"],
      [EDIT, "allowed", "done"],
    ]);
    expect(await eventsOf(target, "sent")).toHaveLength(1);
    expect(await eventsOf(target, "made")).toHaveLength(1);
    const changes = events.flatMap((it) => (it.kind === "result" && it.change ? [it.change] : []));
    expect(changes).toEqual(
      ["Read offer.txt", "Change offer.txt"].map((title) => ({
        kind: "mac",
        title,
        platform: "macos",
        status: "done",
      })),
    );
    expect((await stored(target.workspaceId)).usage).toEqual([]);
    expect(it.answers).toEqual([]);
  });

  it("does not happen when Claude makes another call, or none", async () => {
    const it = await desk([
      bash("touch one"),
      text("It waits."),
      bash("touch two"),
      text("Another waits."),
      text("I forgot."),
    ]);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "Another waits.");
    const [one, two] = ["On your Mac: Run touch one", "On your Mac: Run touch two"];
    expect(await ends(it, target)).toEqual([
      [one, "allowed", "not_run"],
      [two, "open", "waiting"],
    ]);
    await it.decide(target, "allow");
    await untilAnswer(it, target, "I forgot.");
    expect(await ends(it, target)).toEqual([
      [one, "allowed", "not_run"],
      [two, "allowed", "not_run"],
    ]);
    expect([existsSync(resolve(folder, "one")), existsSync(resolve(folder, "two"))]).toEqual([
      false,
      false,
    ]);
  });

  it("asks again in another folder, and says which one it is", async () => {
    const touch = bash("touch made");
    const it = await desk([
      touch,
      text("It waits."),
      bash("cd dir"),
      touch,
      text("It waits too."),
      bash("cd dir"),
      touch,
      text("Done."),
    ]);
    const { target, folder } = await it.newThread();
    const dir = resolve(folder, "dir");
    await mkdir(dir);
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits too.");
    expect([folder, dir].map((it) => existsSync(resolve(it, "made")))).toEqual([false, false]);
    const { workspaceId } = it;
    const contents = await Promise.all(
      (await it.cards(target)).map(({ id: requestId }) =>
        it.mira.ask(endpoints.requestContent, { workspaceId, requestId }, null),
      ),
    );
    expect(contents).toMatchObject([{ folder: null }, { folder: dir }]);

    await it.decide(target, "allow");
    await untilAnswer(it, target, "Done.");
    expect([folder, dir].map((it) => existsSync(resolve(it, "made")))).toEqual([false, true]);
  });

  it("asks again in a folder that only looks the same because a part of it is masked", async () => {
    const touch = bash("touch made");
    const names = ["token=alpha", "token=bravo"];
    const it = await desk([
      bash("cd token=alpha"),
      touch,
      text("It waits."),
      bash("cd token=bravo"),
      touch,
      text("It waits too."),
    ]);
    const { target, folder } = await it.newThread();
    await Promise.all(names.map((name) => mkdir(resolve(folder, name))));
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits too.");
    expect(names.map((name) => existsSync(resolve(folder, name, "made")))).toEqual([false, false]);
    expect(await it.cards(target)).toHaveLength(2);
    expect(JSON.stringify(await stored(target.workspaceId))).not.toContain(
      resolve(folder, "token=alpha"),
    );
  });

  it("uses what someone allowed once when Claude makes two such calls at the same time", async () => {
    // Claude Code reads side by side, and asks for what is outside of the folder.
    const outside: [string, object] = ["Read", { file_path: "/etc/hosts" }];
    const it = await desk([
      { calls: [outside] },
      text("It waits."),
      { calls: [outside, outside] },
      text("One waits."),
    ]);
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "One waits.");
    expect(await eventsOf(target, "sent")).toHaveLength(1);
    expect((await it.cards(target)).map(({ state, mac }) => [state, mac])).toEqual([
      ["allowed", "done"],
      ["open", "waiting"],
    ]);
  });

  it("tells two calls apart that differ only after what the card can show", async () => {
    const long = "x".repeat(9000);
    const write = (end: string): Answer => ({
      calls: [["Write", { file_path: "long.txt", content: long + end }]],
    });
    const it = await desk([write("1"), text("It waits."), write("2"), text("Both wait.")]);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "Both wait.");
    const cards = await it.cards(target);
    expect(cards.map(({ state, mac }) => [state, mac])).toEqual([
      ["allowed", "not_run"],
      ["open", "waiting"],
    ]);
    for (const { id: requestId } of cards) {
      const { workspaceId } = it;
      const content = await it.mira.ask(endpoints.requestContent, { workspaceId, requestId }, null);
      expect(content).toMatchObject({ kind: "mac", isCut: true });
    }
    expect(existsSync(resolve(folder, "long.txt"))).toBe(false);
  });

  it("asks again when the file is another one by then", async () => {
    const it = await desk([
      readOffer,
      change("nine"),
      text("It waits."),
      change("nine"),
      text("It waits again."),
      readOffer,
      change("nine"),
      text("Done."),
    ]);
    const { target, folder } = await it.newThread();
    const file = resolve(folder, "offer.txt");
    await writeFile(file, "ten euros");
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await writeFile(file, "ten dollars");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits again.");
    expect(await readFile(file, "utf8")).toBe("ten dollars");
    expect(await ends(it, target)).toEqual([
      [EDIT, "allowed", "not_run"],
      [EDIT, "open", "waiting"],
    ]);
    await it.decide(target, "allow");
    await untilAnswer(it, target, "Done.");
    expect(await readFile(file, "utf8")).toBe("nine dollars");
  });

  it("does not happen on another computer, or after the thread moved to the server", async () => {
    const it = await desk(
      [
        bash("touch made"),
        text("It waits."),
        usedUp,
        text("Here now."),
        bash("touch made"),
        text("It waits here."),
        usedUp,
      ],
      plan,
    );
    const { mira, workspaceId } = it;
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    const other = await it.connect();
    await it.untilOffered(2);
    await say(mira, target, "Go on");
    await untilRun(mira, target, "paused");
    await say(mira, target, null, undefined, claudeOn(other.requestId));
    await untilAnswer(it, target, "Here now.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits here.");
    const [title] = (await ends(it, target))[0] ?? [];
    expect(await ends(it, target)).toEqual([
      [title, "allowed", "not_run"],
      [title, "open", "waiting"],
    ]);

    await say(mira, target, "Go on");
    await untilRun(mira, target, "paused");
    await it.decide(target, "allow");
    await goOnCompany(mira, target, await pickModel(mira, workspaceId, "works"));
    await vi.waitFor(async () => expect((await ends(it, target)).at(-1)?.[2]).toBe("not_run"), {
      timeout: 30_000,
    });
    expect(await eventsOf(target, "sent")).toEqual([]);
    expect(existsSync(resolve(folder, "made"))).toBe(false);
  });
});

const search = (query: string): [string, object] => ["mcp__runhall__search_pages", { query }];
const write: [string, object] = ["Write", { file_path: "a.txt", content: "a" }];

describe.concurrent("the calls of one answer", { timeout: 120_000 }, () => {
  it.each<[string, Array<[string, object]>]>([
    ["one of Runhall’s before one on the Mac", [search("zebra"), write]],
    ["one of Runhall’s after one on the Mac", [write, search("zebra")]],
    ["two of Runhall’s", [search("zebra"), search("horse")]],
  ])("each have one result: %s", async (_, calls) => {
    const it = await desk([{ calls }, text("Ready.")]);
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Ready.");
    expect(it.api.asked).toHaveLength(2);
    const told = JSON.stringify(it.api.asked[1]?.messages);
    expect(told.split('"type":"tool_result"')).toHaveLength(3);
    expect(told).not.toContain("computer was lost");
    expect(await ends(it, target)).toHaveLength(calls.includes(write) ? 1 : 0);
  });
});

describe.concurrent("the tools of Runhall", { timeout: 120_000 }, () => {
  it("reach Claude with each form of their input", async () => {
    const it = await desk([]);
    const { mira, workspaceId } = it;
    const values = {
      status: "in_progress" as const,
      summary: null,
      leadId: null,
      startOn: null,
      targetOn: null,
      dealId: null,
      companyId: null,
    };
    const [id, projectId] = [randomUUID(), randomUUID()];
    await mira.ask(
      endpoints.createObjective,
      { workspaceId },
      { id, name: "Ten teams", ...values },
    );
    await mira.ask(
      endpoints.createProject,
      { workspaceId },
      { id: projectId, name: "App", ...values },
    );
    const changes = [
      { property: "status", to: "completed" },
      { property: "project", projectId, isServed: true },
    ];
    it.answers.push(
      { calls: [["ToolSearch", { query: "select:mcp__runhall__change_project" }]] },
      {
        calls: changes.map((given) => [
          "mcp__runhall__change_project",
          { kind: "objective", id, change: given },
        ]),
      },
      text("Ready."),
    );
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Ready.");
    const offered = JSON.stringify(it.api.asked[0]);
    for (const { name } of it.begun[0]?.tools ?? []) {
      expect(offered).toContain(`mcp__runhall__${name}`);
    }
    const sent = it.begun[0]?.tools.find(({ name }) => name === "change_project");
    const loaded = it.api.asked[1]?.tools.find(({ name }) => name.endsWith("change_project"));
    expect(loaded).toMatchObject({ input_schema: sent?.inputSchema });
    const { projects } = await stored(workspaceId);
    expect(projects.find((project) => project.id === id)).toMatchObject({
      status: "completed",
      served: [{ projectId }],
    });
  });
});

describe.concurrent("what reaches Runhall", { timeout: 120_000 }, () => {
  it("has neither a key nor more than 8 KB of a file", async () => {
    const PEM = `-----BEGIN PRIVATE KEY-----\nMIIEow${"k".repeat(80)}\nQmFz${"q".repeat(80)}\n-----END PRIVATE KEY-----`;
    const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
    const it = await desk([
      { calls: [["Read", { file_path: "long.txt" }]] },
      { calls: [["mcp__runhall__search_pages", { query: `${KEY}\n${PEM}` }]] },
      { text: `It says ${KEY} and\n${PEM}\nin it.`.match(/[\s\S]{1,7}/gu) ?? [] },
    ]);
    const { target, folder } = await it.newThread();
    const rows = Array.from({ length: 2000 }, (_, at) => `row ${at} of it`).join("\n");
    await writeFile(resolve(folder, "long.txt"), `${KEY}\n${PEM}\n${rows}`);
    await it.ask(target);
    const { events } = await untilRun(it.mira, target, "complete");
    expect(textsOf({ events }).at(-1)).toBe("It says [masked] and\n[masked]\nin it.");
    const kept = JSON.stringify([await stored(target.workspaceId), it.device.said]);
    for (const secret of ["abcdefghijkl", "MIIEow", "QmFz", "kkkk", "qqqq"]) {
      expect(kept).not.toContain(secret);
    }
    const [result] = await eventsOf(target, "result");
    const saved = JSON.stringify(result?.content);
    expect(saved).toContain("row 1 of it");
    expect(saved).toContain("Cut here");
    expect(Buffer.byteLength(saved)).toBeLessThan(10_000);
    // Claude itself has more of it than Runhall.
    expect(JSON.stringify(it.api.asked[1]?.messages)).toContain("row 900 of it");
  });
});

describe.concurrent("Stop", { timeout: 120_000 }, () => {
  it("ends the command on the Mac and says that nobody knows what it did", async () => {
    const command = bash("echo $$ > pid && sleep 60 && touch marker");
    const it = await desk([command, text("It waits."), command]);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    const pid = await vi.waitFor(
      async () => Number((await readFile(resolve(folder, "pid"), "utf8")).trim() || "none"),
      { timeout: 30_000 },
    );
    expect((await it.cards(target)).map(({ mac }) => mac)).toEqual(["running"]);
    await stop(it.mira, target);
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow("ESRCH"), {
      timeout: 10_000,
    });
    expect((await ends(it, target)).map(([, ...rest]) => rest)).toEqual([["allowed", "unknown"]]);
    expect((await it.cards(target))[0]?.result).toContain("pressed Stop while this ran");
    await vi.waitFor(async () => {
      const { workspaceId } = target;
      expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0);
    });
    expect(existsSync(resolve(folder, "marker"))).toBe(false);
  });
});

describe.concurrent("a plan or key that does not work", { timeout: 120_000 }, () => {
  it.each<[string, Array<Answer>, unknown]>([
    ["limit", [usedUp], "2030-03-17T17:46:40.000Z"],
    ["extra_usage", [extra], expect.anything()],
    [
      "third_party",
      Array<Answer>(20).fill(
        error("Third-party apps now draw from your extra usage, not your plan limits."),
      ),
      null,
    ],
  ])("pauses the run: %s", async (because, failures, resetsAt) => {
    const it = await desk([bash("touch made"), text("It waits."), ...failures], plan);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await say(it.mira, target, "And now?");
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.reason).toEqual({
      kind: "plan_failed",
      because,
      harness: "claude",
      device: "Sam’s MacBook",
      resetsAt,
    });
    // A decision does not spend anything by itself.
    const requests = it.api.asked.length;
    await it.decide(target, "allow");
    expect((await read(it.mira, target)).run.status).toBe("paused");
    expect(it.api.asked).toHaveLength(requests);

    it.answers.splice(0, Infinity, bash("touch made"), text("Done."));
    await say(it.mira, target, null);
    await untilAnswer(it, target, "Done.");
    expect(existsSync(resolve(folder, "made"))).toBe(true);
    expect((await stored(target.workspaceId)).usage).toEqual([]);
  });

  it("shows on the page of devices and in the choice of models who pays", async () => {
    const withKey = await desk([]);
    const withPlan = await desk([], plan);
    const payers = await Promise.all(
      [withKey, withPlan].map(async ({ mira, workspaceId }) => {
        const { devices } = await mira.ask(endpoints.modelChoices, { workspaceId }, null);
        return devices.flatMap(({ harnesses }) => harnesses.map((it) => [it.harness, it.pays]));
      }),
    );
    expect(payers).toEqual([[["claude", "api_key"]], [["claude", "plan"]]]);
  });
});

describe.concurrent("the session of a thread", { timeout: 120_000 }, () => {
  it("goes on with the next message and brings only what is new", async () => {
    const it = await desk([text("One."), text("Two."), text("Three."), text("Four.")]);
    const { target } = await it.newThread();
    const { mira } = it;
    await it.ask(target, "First question");
    await untilAnswer(it, target, "One.");
    await say(mira, target, "Second question");
    await untilAnswer(it, target, "Two.");
    expect(it.begun[0]?.resume).toBeNull();
    expect(it.begun[1]?.resume?.session).toEqual(expect.any(String));
    const told = JSON.stringify(it.api.asked[1]?.messages);
    expect(told.split("First question")).toHaveLength(2);
    expect(told).toContain("Second question");

    // Without its files, a new session gets the whole thread.
    await rm(resolve(it.home, ".claude/projects"), { recursive: true });
    await say(mira, target, "Third question");
    await untilAnswer(it, target, "Three.");
    const again = JSON.stringify(it.api.asked[2]?.messages);
    for (const words of ["First question", "One.", "Second question", "Two.", "Third question"]) {
      expect(again).toContain(words);
    }
    await say(mira, target, "Fourth question");
    await untilAnswer(it, target, "Four.");
    expect(it.begun[3]?.resume?.session).not.toBe(it.begun[1]?.resume?.session);
  });

  it("begins again once the note about its person is another one, or none", async () => {
    const it = await desk([text("One."), text("Two."), text("Three."), text("Four.")]);
    const { mira, workspaceId, agentId } = it;
    const save = (words: string, baseRevision: number) =>
      mira.ask(endpoints.saveNote, { workspaceId, agentId }, { text: words, baseRevision });
    const { revision } = await save("Likes a quokka", 0);
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "One.");
    const next = await save("Likes a wombat", revision);
    await say(mira, target, "And now?");
    await untilAnswer(it, target, "Two.");
    await save("", next.revision);
    await say(mira, target, "And without it?");
    await untilAnswer(it, target, "Three.");
    await say(mira, target, "And again?");
    await untilAnswer(it, target, "Four.");
    expect(it.begun.map(({ resume }) => resume !== null)).toEqual([false, false, false, true]);
    const [first, second, ...rest] = it.api.asked.map((asked) => JSON.stringify(asked));
    expect(first).toContain("quokka");
    expect(second).toContain("wombat");
    expect(second).not.toContain("quokka");
    expect(rest.join("")).not.toMatch(/quokka|wombat/u);
  });
});

it.concurrent(
  "waits longer than a minute for one of Runhall’s tools",
  { timeout: 150_000 },
  async ({ onTestFinished }) => {
    const home = await mkdtemp(resolve(tmpdir(), "runhall-claude-"));
    const script: Array<Answer> = [{ calls: [search("zebra")] }, text("Ready.")];
    const api = await startAnthropic(() => script.shift() ?? {});
    onTestFinished(async () => {
      api.stop();
      await rm(home, { recursive: true, force: true, maxRetries: 5 });
    });
    const steps: Array<string> = [];
    await claude(await claudeHost(home, api.url), home).run(
      {
        conversationId: randomUUID(),
        harness: "claude",
        model: "sonnet",
        instructions: "",
        prompt: [{ role: "user", content: [{ type: "text", text: "Hello" }] }],
        tools: [
          { name: "search_pages", description: "Finds pages", inputSchema: { type: "object" } },
        ],
        resume: null,
      },
      {
        signal: new AbortController().signal,
        draft: () => undefined,
        did: () => undefined,
        refused: () => undefined,
        ask: () => Promise.reject(new Error("It asks nothing")),
        step: ({ text: said }) => steps.push(said),
        result: () => sleep(65_000, { type: "text", value: "After a while" }),
      },
    );
    expect(steps).toEqual(["", "Ready."]);
    expect(JSON.stringify(api.asked[1]?.messages)).toContain("After a while");
  },
);
