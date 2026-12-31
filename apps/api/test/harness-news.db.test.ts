import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { api } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { BEATS, beatsIn } from "../../runner/test/desk.ts";
import type { Act, Same } from "../../runner/test/desk.ts";
import { JPEG } from "../../runner/test/picture.ts";
import { dockerClient } from "../src/platform/docker.ts";
import { controlServer, giveComputer, NO_DOCKER } from "./control-server.ts";
import { listen } from "./devices.ts";
import { read, say, stop, untilRun, work } from "./harness.ts";
import { macDesks } from "./mac-desk.ts";
import { ends, eventsOf, textsOf, untilAnswer } from "./mac-threads.ts";

// What is new while the real Claude Code and Codex work: messages, decisions and pictures.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } }, dockerClient(NO_DOCKER));
});

const plan = { env: { CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-dummy" } };
const text = (words: string): Same => ({ text: words });
const search = (query: string): Act => ({ search: query });
const look: Act = { tool: "screen_look", input: { area: null } };

describe.concurrent.each(Object.entries(macDesks))("%s", { timeout: 120_000 }, (name, desk) => {
  const image = name === "claude" ? '"type":"image"' : '"type":"input_image"';
  async function open(script: Array<Same>, untilEnd?: Promise<void>) {
    const it = await desk(script, { origin, settings: plan, ...(untilEnd && { untilEnd }) });
    const { target, folder } = await it.newThread();
    const untilAsked = (count: number) =>
      vi.waitFor(() => expect(it.api.asked).toHaveLength(count), { timeout: 45_000 });
    const requests = () => it.api.asked.map((asked) => JSON.stringify(asked));
    return { ...it, target, folder, untilAsked, requests };
  }

  /** The same with a computer of the agent and a file in the folder of the thread. */
  async function withScreen(script: Array<Same>) {
    const it = await open(script);
    const { mira, workspaceId, agentId, folder } = it;
    const computer = await controlServer();
    computer.look(Buffer.from(JPEG, "base64"));
    await giveComputer({ workspaceId, agentId, userId: mira.id }, computer.port);
    await writeFile(resolve(folder, "a.txt"), "zebra42");
    const log = () => readFile(resolve(folder, "log.txt"), "utf8").catch(() => "");
    return { ...it, log };
  }

  it("reads a message with the result of the call, and in its place in the history", async () => {
    const [one, two] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const it = await open([
      { text: "I look.", acts: [search("zebra")], until: one.promise },
      { acts: [search("horse")], until: two.promise },
      text("Done."),
    ]);
    const { mira, target } = it;
    await it.ask(target, "First");
    await it.untilAsked(1);
    await say(mira, target, "Hurry");
    one.resolve();
    await it.untilAsked(2);
    await say(mira, target, "And blue");
    two.resolve();
    await untilAnswer(it, target, "Done.");
    const [, second, third] = it.requests();
    // No request goes out with the result and without the message.
    expect(it.api.asked).toHaveLength(3);
    expect(second).toMatch(/First.*zebra.*search_pages answered.*Hurry/u);
    expect(third).toMatch(/zebra.*answered.*Hurry.*horse.*answered.*And blue/u);
    expect(await eventsOf(target, "result")).toHaveLength(0);
  });

  it("lets a command end before it reads a message, and runs it once", async () => {
    const command: Same = {
      acts: [{ run: "echo x >> log.txt; sleep 3; echo zebra$((40+2))", writes: ["."] }],
    };
    const it = await open([command, text("It waits."), command, text("Done."), text("Done.")]);
    const { mira, target, folder } = it;
    await it.ask(target);
    await untilAnswer(it, target, "It waits.");
    await it.decide(target, "allow");
    const log = () => readFile(resolve(folder, "log.txt"), "utf8");
    await vi.waitFor(log, { timeout: 30_000 });
    await say(mira, target, "Hurry");
    await untilAnswer(it, target, "Done.");
    expect(await log()).toBe("x\n");
    expect((await ends(it, target)).map(([, ...rest]) => rest)).toEqual([["allowed", "done"]]);
    expect(it.requests().at(-1)).toMatch(/zebra42.*Hurry/u);
  });

  it("keeps its words once when Stop comes while the turn ends for a message", async () => {
    const [written, ended] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const it = await open(
      [
        { text: ["I look ", "around."], acts: [search("zebra")], until: written.promise },
        text("Done."),
      ],
      ended.promise,
    );
    const { mira, target } = it;
    await it.ask(target, "First");
    await vi.waitFor(
      async () => expect((await read(mira, target)).run.draft?.text).toContain("I look"),
      30_000,
    );
    await say(mira, target, "Hurry");
    written.resolve();
    await vi.waitFor(async () => expect(await eventsOf(target, "step")).toHaveLength(1), 30_000);
    // Longer than it takes to show what is written.
    await sleep(1500);
    await stop(mira, target);
    ended.resolve();
    expect(await eventsOf(target, "stopped")).toEqual([]);
    await say(mira, target, "Go on");
    await untilAnswer(it, target, "Done.");
    expect(it.requests().at(-1)?.split("I look")).toHaveLength(2);
  });

  it("goes on after Allow while the answer still comes", async () => {
    const written = Promise.withResolvers<void>();
    const command: Same = { acts: [{ run: "echo x >> log.txt", writes: ["."] }] };
    const it = await open([
      command,
      { text: ["It ", "waits."], until: written.promise },
      command,
      text("Done."),
    ]);
    const { target, folder } = it;
    await it.ask(target);
    await it.untilAsked(2);
    await vi.waitFor(async () => expect(await it.cards(target)).toHaveLength(1));
    await it.decide(target, "allow");
    await sleep(1500);
    written.resolve();
    const seen = await untilAnswer(it, target, "Done.");
    expect(textsOf(seen)).toContain("It waits.");
    expect(await readFile(resolve(folder, "log.txt"), "utf8")).toBe("x\n");
  });

  it("asks its model nothing more once the plan refuses, also when a message waits", async () => {
    const refused = Promise.withResolvers<void>();
    const it = await open([
      { acts: [search("zebra")] },
      { refuses: "limit", until: refused.promise },
    ]);
    const { mira, target } = it;
    await it.ask(target, "First");
    await it.untilAsked(2);
    await say(mira, target, "Hurry");
    await sleep(1500);
    refused.resolve();
    await untilRun(mira, target, "paused");
    await sleep(3000);
    expect(it.api.asked).toHaveLength(2);
    expect((await read(mira, target)).run.status).toBe("paused");
  });

  it("still brings words and pictures once its saved session is gone", async () => {
    const one = Promise.withResolvers<void>();
    const it = await withScreen([
      text("Red."),
      { acts: [look] },
      { acts: [search("zebra")], until: one.promise },
      text("Done."),
    ]);
    const { mira, target, folder } = it;
    await it.ask(target, "First");
    await untilAnswer(it, target, "Red.");
    const sessions = name === "claude" ? ".claude/projects" : "codex/sessions";
    await rm(resolve(folder, "../..", sessions), { recursive: true });
    await say(mira, target, "Again");
    await it.untilAsked(3);
    await say(mira, target, "Hurry");
    one.resolve();
    await untilAnswer(it, target, "Done.");
    const [, , seen, last] = it.requests();
    expect(seen).toMatch(/First.*Red\..*Again/u);
    expect(seen).toContain(image);
    expect(last).toMatch(/Again.*zebra.*answered.*Hurry/u);
    expect(it.api.asked).toHaveLength(4);
  });

  it("shows each picture once, together with the result of its call", async () => {
    const tokens = { input: 40, output: 6 };
    const it = await withScreen([
      { acts: [look], tokens },
      { acts: [look], tokens },
      { text: "I see it.", tokens },
    ]);
    const { mira, workspaceId, target } = it;
    await it.ask(target);
    await untilAnswer(it, target, "I see it.");
    expect(it.api.asked).toHaveLength(3);
    // Only a model that writes scripts is told how it sees one. The stand-in runs just that example.
    expect(it.requests()[0]?.includes("image(lines.pop())")).toBe(name === "codex");
    const [, second = "", third = ""] = it.requests();
    expect([second, third].map((asked) => asked.split(image).length - 1)).toEqual([1, 2]);
    expect([second, third].map((asked) => asked.split("picture kept").length - 1)).toEqual([1, 2]);
    expect(it.begun).toHaveLength(1);
    await vi.waitFor(async () => {
      const used = await mira.ask(api.devices.readPlanUsage, { workspaceId }, { period: "7d" });
      expect(used.rows).toMatchObject([{ input: 3 * 40, output: 3 * 6 }]);
    });
  });

  describe.concurrent("with a call of its own beside the last one of Runhall", () => {
    // Codex runs a command that changes nothing without a question, and Claude Code reads a file so.
    const reads: Act = name === "claude" ? { read: "a.txt" } : { run: "sleep 3; cat a.txt" };
    const writes: Act = { run: "sleep 1; echo x >> log.txt; echo zebra$((40+2))", writes: ["."] };
    it("ends one that runs before a message begins a turn", async () => {
      const one = Promise.withResolvers<void>();
      const it = await withScreen([
        { acts: [look, reads], isAtOnce: true },
        { acts: [search("horse"), reads], isAtOnce: true, until: one.promise },
        text("Done."),
        text("Done."),
      ]);
      const { mira, target } = it;
      await it.ask(target, "First");
      await it.untilAsked(2);
      await say(mira, target, "Hurry");
      one.resolve();
      await untilAnswer(it, target, "Done.");
      const second = it.requests()[1] ?? "";
      expect(second).toContain("picture kept");
      expect(second).toContain("zebra42");
      expect(second.split(image)).toHaveLength(2);
      // Claude Code may ask with the results alone before it hears that something new came.
      expect(it.requests().at(-1)).toMatch(/zebra42.*zebra42.*Hurry/u);
      expect((await ends(it, target)).map(([, , end]) => end)).toEqual([]);
    });

    it("reads a message also when its model answered while the turn ended", async () => {
      const slow: Act = name === "claude" ? reads : { run: "sleep 9; cat a.txt" };
      const one = Promise.withResolvers<void>();
      const it = await withScreen([
        { acts: [look, slow], yields: true },
        { text: "Red.", until: one.promise },
        text("Done."),
      ]);
      const { mira, target } = it;
      await it.ask(target, "First");
      await it.untilAsked(2);
      // The command of Codex still runs.
      expect(it.requests()[1]?.split(image)).toHaveLength(2);
      await say(mira, target, "Hurry");
      await sleep(1000);
      one.resolve();
      await untilAnswer(it, target, "Done.");
      // Claude Code has nothing to end here, so its answer can be cut short.
      expect(it.requests().at(-1)).toMatch(
        name === "codex" ? /First.*Red\..*Hurry/u : /First.*Hurry/u,
      );
      expect(it.api.asked).toHaveLength(3);
    });

    it("shows a picture that a message kept from the model, because its script had more to do", async () => {
      const long: Act = { run: "echo x >> log.txt; sleep 4", writes: ["."] };
      const it = await withScreen([
        { acts: [long] },
        text("It waits."),
        { acts: [look, long, search("horse")] },
        text("Done."),
        text("Done."),
      ]);
      const { mira, target, log } = it;
      await it.ask(target, "First");
      await untilAnswer(it, target, "It waits.");
      await it.decide(target, "allow");
      await vi.waitFor(async () => expect(await log()).toBe("x\n"), 30_000);
      await say(mira, target, "Hurry");
      await untilAnswer(it, target, "Done.");
      expect(it.requests().at(-1)).toMatch(/picture kept.*Hurry/u);
      expect(it.requests().slice(3).join()).toContain(image);
    });

    it("shows the card of one that waits, and does one that was allowed once", async () => {
      const both: Same = { acts: [look, writes], isAtOnce: true };
      const it = await withScreen([both, text("It waits."), both, text("Done.")]);
      const { target, log } = it;
      await it.ask(target);
      await untilAnswer(it, target, "It waits.");
      expect(await it.cards(target)).toMatchObject([{ state: "open" }]);
      expect(await log()).toBe("");
      await it.decide(target, "allow");
      await untilAnswer(it, target, "Done.");
      expect(await log()).toBe("x\n");
      // Codex can start the command first. The refusal then comes before the first picture.
      expect(it.requests().at(-1)).toContain(image);
      expect(it.requests().at(-1)).toMatch(/zebra42/u);
      expect((await ends(it, target)).map(([, ...rest]) => rest)).toEqual([["allowed", "done"]]);
      expect(it.api.asked).toHaveLength(4);
    });

    it("ends one at once with Stop", async () => {
      const both: Same = { acts: [look, { run: BEATS, writes: ["."] }], isAtOnce: true };
      const it = await withScreen([both, text("It waits."), both]);
      const { mira, target, folder } = it;
      await it.ask(target);
      await untilAnswer(it, target, "It waits.");
      await it.decide(target, "allow");
      await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("goes on"), 30_000);
      await sleep(1500);
      expect(await beatsIn(folder)).toBe("goes on");
      await stop(mira, target);
      await vi.waitFor(async () => expect(await beatsIn(folder)).toBe("over"), 5000);
      expect(it.api.asked).toHaveLength(3);
    });
  });
});
