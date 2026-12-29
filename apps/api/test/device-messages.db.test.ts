import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { endpoints } from "@company/shared";
import type { MacCall } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDesk, listen, stepOf } from "./devices.ts";
import { read, say, stop, stored, unrestricted, untilRun, work } from "./harness.ts";
import type { Target } from "./harness.ts";
import { addAgent, addSkill, unique } from "./skill-harness.ts";

// Messages that a person writes while a turn is under way on their computer. The test is the computer.
const { origin } = await listen();
beforeAll(async () => {
  await work({ limits: { retries: [100, 100] } });
});

type Desk = Awaited<ReturnType<typeof bareDesk>>;
const search = (callId: string) => ({
  callId,
  tool: "search_pages",
  input: { query: "zebra" },
});
const command: MacCall = {
  tool: "Bash",
  input: { command: "sleep 60" },
  platform: "macos",
  isMasked: false,
  isCut: false,
};
const onMac = (callId: string) => ({ callId, tool: "mac", input: command });
/** One that has read everything up to there. */
const knowing = (position: number, step: ReturnType<typeof stepOf>) => ({
  ...step,
  through: position,
});

/** The next words that go down, and no result of a call before them. */
async function wordsOn({ line }: Desk) {
  const { result } = await line.next("result");
  if (!("position" in result)) {
    throw new Error("These are no words");
  }
  return result;
}
const waitingOn = ({ line }: Desk) =>
  line.heard.filter(({ type }) => type === "begin" || type === "result");
/** What the model is asked, in order: the words of the person and its own. */
const historyOf = ({ prompt }: { prompt: Array<unknown> }) =>
  JSON.stringify(prompt).match(/First|Hurry|And now\?|Red\.|Blue\.|Done\./gu);
const messagesOf = async ({ workspaceId, conversationId }: Target) =>
  (await stored(workspaceId)).log.filter(
    (event) => event.conversationId === conversationId && event.kind === "message",
  );

describe.concurrent("a message while the agent works on a computer", () => {
  it("goes down before the result of a call, and the turn goes on", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const { say: tell } = await line.begin();
    const id = randomUUID();
    // A double click.
    await Promise.all([say(mira, target, "Hurry", id), say(mira, target, "Hurry", id)]);
    const { position, text } = await wordsOn(it);
    expect(text).toBe("Hurry");
    tell(2, stepOf("", search("a")));
    await expect(line.next("result")).resolves.toMatchObject({
      number: 2,
      result: { callId: "a" },
    });
    tell(3, knowing(position, stepOf("Done.")));
    await untilRun(mira, target, "complete");
    expect(waitingOn(it)).toEqual([]);
    expect(await messagesOf(target)).toHaveLength(1);

    await say(mira, target, "And now?");
    const { begin } = await line.begin();
    expect(historyOf(begin)).toEqual(["First", "Hurry", "Done.", "And now?"]);
    expect(JSON.stringify(begin.prompt)).toMatch(/search_pages.*Hurry/u);
  });

  it("is read in the next turn when the last answer had not read it", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const { say: tell } = await line.begin();
    await say(mira, target, "Hurry");
    await wordsOn(it);
    tell(2, stepOf("Red."));
    const next = await line.begin();
    expect(historyOf(next.begin)).toEqual(["First", "Red.", "Hurry"]);
    expect(next.begin.resume).toBeNull();
    next.say(2, stepOf("Done."));
    await untilRun(mira, target, "complete");
    expect(await messagesOf(target)).toHaveLength(1);
  });

  it("stands once and is answered, whichever comes first at the end of a turn", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    for (const delay of [-60, -20, 0, 20, 60, 200]) {
      const target = await ask("First");
      const one = await line.begin();
      await Promise.all([
        sleep(Math.max(0, delay)).then(() => say(mira, target, "Hurry")),
        sleep(Math.max(0, -delay)).then(() => {
          one.say(2, stepOf("Red."));
        }),
      ]);
      const next = await line.begin();
      expect(historyOf(next.begin)).toEqual(["First", "Red.", "Hurry"]);
      next.say(2, stepOf("Done."));
      await untilRun(mira, target, "complete");
      line.heard.splice(0);
    }
  });

  it("keeps those apart that the model has read and has not", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const { say: tell } = await line.begin();
    await say(mira, target, "Hurry");
    const { position } = await wordsOn(it);
    await say(mira, target, "And now?");
    const later = await wordsOn(it);
    expect(later.position).toBeGreaterThan(position);
    tell(2, { ...knowing(position, stepOf("Blue.")), isLast: false });
    tell(3, knowing(position, stepOf("Red.")));
    const { begin } = await line.begin();
    expect(historyOf(begin)).toEqual(["First", "Hurry", "Blue.", "Red.", "And now?"]);
  });

  it("goes down while a command runs on the computer", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const { say: tell } = await line.begin();
    tell(2, stepOf("", onMac("a")));
    await vi.waitFor(async () => {
      const { events } = await read(mira, target);
      expect(events.map(({ kind }) => kind)).toContain("step");
    });
    await say(mira, target, "Hurry");
    const { position } = await wordsOn(it);
    tell(3, { kind: "did", callId: "a", status: "done", text: "Slept" });
    tell(4, knowing(position, stepOf("Done.")));
    await untilRun(mira, target, "complete");
    expect(waitingOn(it)).toEqual([]);
  });

  it("says the same as in the history, with its skill, its agent and its file", async () => {
    const it = await bareDesk(origin);
    const { mira, workspaceId, line, ask } = it;
    const agentId = await addAgent(mira, workspaceId, null);
    const { skillId } = await addSkill(mira, workspaceId, unique(), { body: "Sort by date." });
    const target = await ask("First");
    const { say: tell } = await line.begin();
    const file = await mira.upload(workspaceId, "costs.csv", "May,12");
    const plain = { files: [], skills: [] };
    const mention = { kind: "agent" as const, id: agentId };
    const down = [];
    for (const message of [
      { ...plain, text: "@Helper Hurry", mention },
      { ...plain, text: "Hurry", files: [file.id], skills: [skillId] },
    ]) {
      await mira.ask(endpoints.say, target, { id: randomUUID(), ...message });
      down.push((await wordsOn(it)).text);
    }
    const [chosen, whole] = down;
    expect(chosen).toContain(agentId);
    expect(whole).toMatch(/Hurry[^]*costs\.csv[^]*Sort by date\./u);
    tell(2, stepOf("Red."));
    const { begin } = await line.begin();
    expect(begin.prompt.slice(-2)).toEqual(
      down.map((text) => ({ role: "user", content: [{ type: "text", text }] })),
    );
  });

  it("does not reach a turn that Stop has ended", async () => {
    const it = await bareDesk(origin);
    const { mira, line, ask } = it;
    const target = await ask("First");
    const { turnId } = await line.begin();
    await stop(mira, target);
    await say(mira, target, "Hurry");
    await expect(line.next("stop")).resolves.toMatchObject({ turnId });
    const next = await line.begin();
    expect(historyOf(next.begin)).toEqual(["First", "Hurry"]);
    expect(waitingOn(it)).toEqual([]);
  });

  it("does not reach a model whose plan costs extra, and sending it again asks nothing", async () => {
    const it = await bareDesk(origin);
    const { mira, workspaceId, line, ask } = it;
    const target = await ask("First");
    const { turnId, say: tell } = await line.begin();
    const refusal = { kind: "refused" as const, reason: "extra_usage" as const, resetsAt: null };
    tell(2, { ...refusal, isOver: false });
    await vi.waitFor(async () => {
      const parts = await unrestricted((tx) =>
        tx.turnPart.count({ where: { workspaceId, turnId } }),
      );
      expect(parts).toBe(2);
    });
    const id = randomUUID();
    await say(mira, target, "Hurry", id);
    await sleep(1500);
    tell(3, stepOf("", onMac("a"), search("b")));
    // Its calls still end.
    await expect(line.next("result")).resolves.toMatchObject({ result: { callId: "b" } });
    tell(4, { kind: "did", callId: "a", status: "done", text: "Slept" });
    tell(5, { ...refusal, isOver: true });
    await untilRun(mira, target, "paused");
    await say(mira, target, "Hurry", id);
    await sleep(1500);
    const { run } = await untilRun(mira, target, "paused");
    expect(run.reason).toMatchObject({ because: "extra_usage" });
    expect(waitingOn(it)).toEqual([]);
  });
});
