import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { BEATS, beatsIn } from "../../runner/test/desk.ts";
import type { Act, Same } from "../../runner/test/desk.ts";
import { goOnCompany, listen, untilWaits } from "./devices.ts";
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
import { macDesks } from "./mac-desk.ts";
import { ends, eventsOf, textsOf, untilAnswer } from "./mac-threads.ts";

// The real Claude Code and Codex, API and worker against stand-ins for their providers. A person may
// notice no difference between them, so each case runs with both.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

const readOffer: Same = { acts: [{ read: "offer.txt" }] };
const change = (price: string): Same => ({
  acts: [{ edit: "offer.txt", old: "ten", next: price }],
});
const run = (command: string): Same => ({ acts: [{ run: command, writes: ["."] }] });
const touch = (name: string) => run("touch " + name);
const text = (words: string): Same => ({ text: words });
const usedUp: Same = { refuses: "limit" };
const write: Act = { write: "a.txt", content: "a" };
const search = (query: string): Act => ({ search: query });
const plan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };
const EDIT = "On your Mac: Change offer.txt";

// On GitHub the longest of them take almost two minutes, because the real programs share few cores.
describe.concurrent.each(Object.entries(macDesks))("%s", { timeout: 240_000 }, (name, desk) => {
  const open = (script: Array<Same>) => desk(script, { origin, settings: plan });

  it("happens once after Allow, and not at all after Don’t allow", async () => {
    const it = await open([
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
    await writeFile(file, "ten\neuros\n");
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
      const longer = it.mira.call(api.requests.decide, params, { decision: "allow", ...more });
      expect(await outcome(longer)).toEqual(problem(400, "invalid"));
    }
    await it.decide(target, "decline");
    await untilAnswer(it, target, "Then not.");
    expect(await readFile(file, "utf8")).toBe("ten\neuros\n");
    expect(await eventsOf(target, "sent")).toEqual([]);

    await say(it.mira, target, "Do it after all");
    await untilAnswer(it, target, "It waits again.");
    await it.decide(target, "allow");
    const { events } = await untilAnswer(it, target, "Done.");
    expect(await readFile(file, "utf8")).toBe("nine\neuros\n");
    expect(await ends(it, target)).toEqual([
      [EDIT, "declined", "waiting"],
      [EDIT, "allowed", "done"],
    ]);
    expect(await eventsOf(target, "sent")).toHaveLength(1);
    expect(await eventsOf(target, "made")).toHaveLength(1);
    const changes = events.flatMap((it) => (it.kind === "result" && it.change ? [it.change] : []));
    expect(changes).toEqual(
      [name === "claude" ? "Read offer.txt" : "Run cat offer.txt", "Change offer.txt"].map(
        (title) => ({
          kind: "mac",
          title,
          platform: "macos",
          status: "done",
        }),
      ),
    );
    expect((await stored(target.workspaceId)).usage).toEqual([]);
    expect(it.answers).toEqual([]);
  });

  it("runs one of two that wait only when that one was allowed", async () => {
    const it = await open([
      { acts: [...(touch("one").acts ?? []), ...(touch("two").acts ?? [])] },
      text("Both wait."),
      touch("one"),
      text("Done."),
    ]);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Both wait.");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "Done.");
    expect(await ends(it, target)).toEqual([
      ["On your Mac: Run touch one", "allowed", "done"],
      ["On your Mac: Run touch two", "open", "waiting"],
    ]);
    expect(["one", "two"].map((file) => existsSync(resolve(folder, file)))).toEqual([true, false]);
  });

  it("does not happen when the model makes another call, or none", async () => {
    const it = await open([
      touch("one"),
      text("It waits."),
      touch("two"),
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

  it("tells two calls apart that differ only after what the card can show", async () => {
    const long = "x".repeat(9000);
    const write = (end: string): Same => ({ acts: [{ write: "long.txt", content: long + end }] });
    const it = await open([write("1"), text("It waits."), write("2"), text("Both wait.")]);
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
      const content = await it.mira.ask(api.requests.readContent, { workspaceId, requestId }, null);
      expect(content).toMatchObject({ kind: "mac", isCut: true });
    }
    expect(existsSync(resolve(folder, "long.txt"))).toBe(false);
  });

  it("asks again when the file is another one by then", async () => {
    const it = await open([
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
    await writeFile(file, "ten\neuros\n");
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await writeFile(file, "ten\ndollars\n");
    await it.decide(target, "allow");
    await untilAnswer(it, target, "It waits again.");
    expect(await readFile(file, "utf8")).toBe("ten\ndollars\n");
    expect(await ends(it, target)).toEqual([
      [EDIT, "allowed", "not_run"],
      [EDIT, "open", "waiting"],
    ]);
    expect((await it.cards(target))[0]?.result).toContain(
      "The file changed after you allowed this",
    );
    await it.decide(target, "allow");
    await untilAnswer(it, target, "Done.");
    expect(await readFile(file, "utf8")).toBe("nine\ndollars\n");
  });

  it("does not happen on another computer, or after the thread moved to the server", async () => {
    const it = await open([
      touch("made"),
      text("It waits."),
      usedUp,
      text("Here now."),
      touch("made"),
      text("It waits here."),
      usedUp,
    ]);
    const { mira, workspaceId } = it;
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    const other = await it.connect();
    await it.untilOffered(2);
    await say(mira, target, "Go on");
    await untilRun(mira, target, "paused");
    await say(mira, target, null, undefined, it.modelOn(other.requestId));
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

  it.each<[string, Array<Act>]>([
    ["one of Runhall’s before one on the Mac", [search("zebra"), write]],
    ["one of Runhall’s after one on the Mac", [write, search("zebra")]],
    ["two of Runhall’s", [search("zebra"), search("horse")]],
  ])("loses the result of no call of an answer: %s", async (_, calls) => {
    const it = await open([{ acts: calls }, text("Ready.")]);
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "Ready.");
    expect(it.api.asked).toHaveLength(2);
    expect(JSON.stringify(it.api.asked[1])).not.toContain("computer was lost");
    expect(await ends(it, target)).toHaveLength(calls.includes(write) ? 1 : 0);
  });

  it("tells Runhall no key, no login and no more than 8 KB of a file", async () => {
    const PEM = `-----BEGIN PRIVATE KEY-----\nMIIEow${"k".repeat(80)}\nQmFz${"q".repeat(80)}\n-----END PRIVATE KEY-----`;
    const KEY = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
    const it = await open([
      { acts: [{ read: "long.txt" }] },
      { acts: [{ search: `${KEY}\n${PEM}` }] },
      { text: `It says ${KEY} and\n${PEM}\nin it.`.match(/[\s\S]{1,7}/gu) ?? [] },
    ]);
    const { target, folder } = await it.newThread();
    const rows = Array.from({ length: 2000 }, (_, at) => `row ${at} of it`).join("\n");
    await writeFile(resolve(folder, "long.txt"), `${KEY}\n${PEM}\n${rows}`);
    await it.ask(target);
    const { events } = await untilRun(it.mira, target, "complete");
    expect(textsOf({ events }).at(-1)).toBe("It says [masked] and\n[masked]\nin it.");
    const kept = JSON.stringify([await stored(target.workspaceId), it.device.said]);
    for (const secret of ["abcdefghijkl", "MIIEow", "QmFz", "kkkk", "qqqq", "LEAK"]) {
      expect(kept).not.toContain(secret);
    }
    const [result] = await eventsOf(target, "result");
    const saved = JSON.stringify(result?.content);
    expect(saved).toContain("row 1 of it");
    expect(saved).toContain("Cut here");
    expect(Buffer.byteLength(saved)).toBeLessThan(10_000);
    // The coding tool itself has more of it than Runhall.
    expect(JSON.stringify(it.api.asked[1])).toContain("row 900 of it");
  });

  it("ends a command on Stop and says that nobody knows what it did", async () => {
    const command = run(BEATS);
    const it = await open([command, text("It waits."), command]);
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("goes on"), {
      timeout: 30_000,
    });
    expect((await it.cards(target)).map(({ mac }) => mac)).toEqual(["running"]);
    await stop(it.mira, target);
    await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("over"), { timeout: 10_000 });
    expect((await ends(it, target)).map(([, ...rest]) => rest)).toEqual([["allowed", "unknown"]]);
    expect((await it.cards(target))[0]?.result).toContain("pressed Stop while this ran");
    await vi.waitFor(async () => {
      const { workspaceId } = target;
      expect(await unrestricted((tx) => tx.turn.count({ where: { workspaceId } }))).toBe(0);
    });
  });

  it.each(["signed_out", "limit", "third_party"] as const)(
    "pauses once for %s, and goes on when someone continues",
    async (because) => {
      // Claude Code asks more than once about some of them.
      const refusals = Array.from({ length: 20 }, (): Same => ({ refuses: because }));
      const it = await open([touch("made"), text("It waits."), ...refusals]);
      const { target, folder } = await it.newThread();
      await it.ask(target);
      await untilAnswer(it, target, "It waits.");
      await say(it.mira, target, "And now?");
      const { run: paused } = await untilRun(it.mira, target, "paused");
      expect(paused.reason).toEqual({
        kind: "plan_failed",
        harness: name,
        because,
        device: "Sam’s MacBook",
        resetsAt: name === "claude" && because === "limit" ? "2030-03-17T17:46:40.000Z" : null,
      });
      // A decision does not spend anything by itself.
      const requests = it.api.asked.length;
      await it.decide(target, "allow");
      expect((await read(it.mira, target)).run.status).toBe("paused");
      expect(it.api.asked).toHaveLength(requests);

      it.answers.splice(0, Infinity, touch("made"), text("Done."));
      await say(it.mira, target, null);
      await untilAnswer(it, target, "Done.");
      expect(existsSync(resolve(folder, "made"))).toBe(true);
      expect((await stored(target.workspaceId)).usage).toEqual([]);
    },
  );

  it("hands work over on the same computer, and reads what came of it", async () => {
    const tasks = [{ title: "Costs", task: "Look at the zebra costs" }];
    const it = await open([
      { acts: [{ tool: "delegate", input: { tasks } }] },
      // The task and the end of this answer can come in either order.
      text("Looked."),
      text("Looked."),
      text("Costs fell."),
    ]);
    const { target } = await it.newThread();
    await it.ask(target);
    const { tasks: made } = await untilAnswer(it, target, "Costs fell.");
    expect(made).toMatchObject([{ title: "Costs", state: "complete", open: false }]);
    const [caller, task, ...rest] = it.begun;
    expect(task).toMatchObject({ harness: name, model: caller?.model, own: true });
    expect(task?.conversationId).toBe(made[0]?.conversationId);
    expect(JSON.stringify(task?.prompt)).toContain("Look at the zebra costs");
    expect(rest.map(({ conversationId }) => conversationId)).toEqual([target.conversationId]);
    expect(it.api.asked).toHaveLength(4);
    expect((await stored(target.workspaceId)).usage).toEqual([]);
  });

  it("starts a thread without a model when its person allows it after disconnecting", async () => {
    const financeId = randomUUID();
    const input = { text: "Look at the zebra", agentId: financeId };
    const it = await open([{ acts: [{ tool: "start_thread", input }] }, text("It waits.")]);
    const { mira, workspaceId, agentId } = it;
    // The other agent has a model that the workspace pays, which nobody chose here.
    await mira.ask(
      api.agents.create,
      { workspaceId, agentId: financeId },
      {
        name: "Finance",
        face: "📊",
        instructions: "Look at costs.",
        model: await pickModel(mira, workspaceId, "works"),
        access: { kind: "private" },
        skillIds: [],
      },
    );
    const tool = { workspaceId, agentId, tool: "start_thread" };
    await mira.ask(api.agentTools.set, tool, { rule: "ask", base: "on" });
    const { target } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    const { requestId: deviceId } = it.device;
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    await it.decide(target, "allow");
    await vi.waitFor(async () => expect((await it.cards(target))[0]?.isDone).toBe(true), 20_000);
    const { conversations, usage } = await stored(workspaceId);
    const started = conversations.find(({ id }) => id !== target.conversationId);
    expect(started).toMatchObject({ deviceId: null, connectionId: null, model: null });
    const { run: its } = await read(mira, { workspaceId, conversationId: started?.id ?? "" });
    expect([its.status, its.reason, usage]).toEqual(["paused", "model_removed", []]);
    expect(it.api.asked).toHaveLength(2);
  });

  it("asks nothing more once another task was paid with extra usage", async () => {
    const noted = Promise.withResolvers<void>();
    const it = await open([{ acts: [search("a")], until: noted.promise }, text("Done.")]);
    const { target } = await it.newThread();
    await it.ask(target);
    await vi.waitFor(() => expect(it.api.asked).toHaveLength(1), { timeout: 30_000 });
    // As another turn of these threads says it, which Codex cannot.
    const refused = {
      kind: "plan_failed",
      because: "extra_usage",
      harness: name,
      device: "Sam’s MacBook",
      resetsAt: null,
    };
    await unrestricted((tx) =>
      tx.conversation.updateMany({ where: { id: target.conversationId }, data: { refused } }),
    );
    noted.resolve();
    const { run: paused } = await untilRun(it.mira, target, "paused");
    expect(paused.reason).toMatchObject({ kind: "plan_failed", because: "extra_usage" });
    await say(it.mira, target, null);
    await untilAnswer(it, target, "Done.");
    expect(it.api.asked).toHaveLength(2);
  });

  it("counts an answer that was paid before the plan refused the next one", async () => {
    const it = await open([
      { acts: [search("a")], tokens: { input: 40, output: 6 } },
      ...Array.from({ length: 20 }, (): Same => ({ refuses: "limit" })),
    ]);
    const { target } = await it.newThread();
    await it.ask(target);
    const { run } = await untilRun(it.mira, target, "paused");
    expect(run.used).toMatchObject({ tokens: 46 });
  });

  it("waits while its computer is away, and goes on by itself with the whole thread", async () => {
    const it = await desk([text("One."), text("Two.")], { origin, isApart: true });
    const { mira } = it;
    const { target } = await it.newThread();
    await it.ask(target, "First question");
    await untilAnswer(it, target, "One.");
    await it.runner().away();
    await say(mira, target, "Second question");
    expect(await untilWaits(mira, target)).toMatchObject({ device: "Sam’s MacBook" });
    await say(mira, target, "And hurry");
    expect(it.api.asked).toHaveLength(1);
    await it.runner().back();
    await untilAnswer(it, target, "Two.");
    expect(it.api.asked).toHaveLength(2);
    const told = JSON.stringify(it.api.asked[1]);
    for (const words of ["First question", "One.", "Second question", "And hurry"]) {
      expect(told.split(words)).toHaveLength(2);
    }
  });

  it("goes on with the company once its plan is used up, and later on the computer again", async () => {
    const it = await open([touch("made"), text("It waits."), usedUp, text("Back here.")]);
    const { mira, workspaceId } = it;
    const { target, folder } = await it.newThread();
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await say(mira, target, "Go on");
    await untilRun(mira, target, "paused");
    const model = await pickModel(mira, workspaceId, "works");
    const went = await goOnCompany(mira, target, model);
    expect(went).toMatchObject({ shared: false, model, device: null });
    const done = await untilRun(mira, target, "complete");
    expect(done.events.filter(({ kind }) => kind === "company")).toMatchObject([
      { device: "Sam’s MacBook", model: "works" },
    ]);
    expect(done.requests).toMatchObject([{ state: "closed" }]);
    expect(it.api.asked).toHaveLength(3);

    await say(mira, target, "Back home", undefined, it.modelOn(it.device.requestId));
    await untilAnswer(it, target, "Back here.");
    expect(it.begun.at(-1)?.resume).toBeNull();
    const told = JSON.stringify(it.api.asked[3]);
    for (const words of ["Please do it", "It waits.", "Go on", "Back home"]) {
      expect(told).toContain(words);
    }
    expect(existsSync(resolve(folder, "made"))).toBe(false);
  });

  it("goes on with its session after the next message and brings only what is new", async () => {
    const it = await open([text("One."), text("Two."), text("Three."), text("Four.")]);
    const { target } = await it.newThread();
    const { mira } = it;
    await it.ask(target, "First question");
    await untilAnswer(it, target, "One.");
    await say(mira, target, "Second question");
    await untilAnswer(it, target, "Two.");
    expect(it.begun[0]?.resume).toBeNull();
    expect(it.begun[1]?.resume?.session).toEqual(expect.any(String));
    const told = JSON.stringify(it.api.asked[1]);
    expect(told.split("First question")).toHaveLength(2);
    expect(told).toContain("Second question");

    // Without its files, a new session gets the whole thread.
    await rm(resolve(it.home, name === "claude" ? ".claude/projects" : "codex/sessions"), {
      recursive: true,
    });
    await say(mira, target, "Third question");
    await untilAnswer(it, target, "Three.");
    const again = JSON.stringify(it.api.asked[2]);
    for (const words of ["First question", "One.", "Second question", "Two.", "Third question"]) {
      expect(again).toContain(words);
    }
    await say(mira, target, "Fourth question");
    await untilAnswer(it, target, "Four.");
    expect(it.begun[3]?.resume?.session).not.toBe(it.begun[1]?.resume?.session);
  });

  it("begins its session again once the note about its person is another one, or none", async () => {
    const it = await open([text("One."), text("Two."), text("Three."), text("Four.")]);
    const { mira, workspaceId, agentId } = it;
    const save = (words: string, baseRevision: number) =>
      mira.ask(api.agents.saveNote, { workspaceId, agentId }, { text: words, baseRevision });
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
