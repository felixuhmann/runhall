import { api, endpoints } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { bareDesk, goOnCompany, heardSecondsAgo, listen, stepOf, untilOnline } from "./devices.ts";
import {
  pickModel,
  read,
  requestsAbout,
  say,
  stored,
  unrestricted,
  untilRun,
  work,
} from "./harness.ts";
import type { Target } from "./harness.ts";
import { lessonsIn, skillsNamed } from "./learning-harness.ts";
import { unique } from "./skill-harness.ts";

const server = await listen({ limits: { report: 60_000 } });

beforeAll(async () => {
  await work({ limits: { retries: [100, 100], quiet: 0, lookBackSteps: 2 } });
});

type Desk = Awaited<ReturnType<typeof bareDesk>>;
type Line = Desk["line"];

/** Mira's computer, in a workspace that also has a model to pay for. */
async function desk() {
  const it = await bareDesk(server.origin);
  const company = await pickModel(it.mira, it.workspaceId, "learner");
  return { ...it, company };
}

const call = (callId: string, name: string, input: object) => ({ callId, tool: name, input });
const search = (callId: string) => call(callId, "search_pages", { query: "zebra" });
const creates = (callId: string, name: string) =>
  call(callId, "create_skill", {
    name,
    description: `Writes the ${name}`,
    body: "Sort by date.",
    reason: "Asked to save it",
  });

/** Two steps, so that the agent looks back. */
async function answer(line: Line, text = "") {
  const turn = await line.begin();
  expect(turn.begin.own).toBe(true);
  turn.say(2, stepOf(text, search("a")));
  await line.next("result");
  turn.say(3, stepOf("Costs fell."));
  return turn;
}
async function lookBackOn(line: Line) {
  const turn = await line.begin();
  expect(turn.begin.own).toBe(false);
  expect(JSON.stringify(turn.begin.prompt)).toContain("Look back at the thread above.");
  return turn;
}

const jobsOf = ({ conversationId }: Target) =>
  unrestricted(
    (tx) => tx.$queryRaw<Array<{ state: string }>>`
      SELECT state::text FROM pgboss.job
      WHERE name = 'look-backs' AND data->>'conversationId' = ${conversationId}`,
  );
/** Waits until nothing more is planned for the thread. */
const settled = (target: Target, count = 1) =>
  expect
    .poll(async () => (await jobsOf(target)).map(({ state }) => state), { timeout: 30_000 })
    .toEqual(Array.from({ length: count }, () => "completed"));
const turnsIn = (workspaceId: string) =>
  unrestricted((tx) => tx.turn.findMany({ where: { workspaceId } }));

/** What is there after a look back that did nothing. Nobody paid, and later work can still teach. */
async function leftOf({ mira, workspaceId }: Desk, target: Target) {
  const { run, events, requests } = await read(mira, target);
  const { conversations, skills, usage } = await stored(workspaceId);
  return {
    run: [run.status, run.reason, run.waitsForDevice],
    last: events.at(-1),
    lookedBackTo: conversations.map(({ lookedBackTo }) => lookedBackTo),
    added: [requests, skills, usage, await turnsIn(workspaceId)].flat(),
  };
}
const untouched = {
  run: ["complete", null, false],
  last: expect.objectContaining({ kind: "step", text: "Costs fell." }) as unknown,
  lookedBackTo: [0],
  added: [],
};

// One after the other, because a server looks back at two threads at a time.
describe("looking back on a device", () => {
  it("learns there in a session of its own, without the note about the person", async () => {
    const it = await desk();
    const { mira, workspaceId, agentId, line, picked } = it;
    const [name, words, secret] = [unique(), unique(), unique()];
    await mira.ask(
      api.agents.saveNote,
      { workspaceId, agentId },
      { text: secret, baseRevision: 0 },
    );
    const target = await it.ask(words);
    const first = await answer(line);
    expect(JSON.stringify(first.begin)).toContain(secret);
    const { begin, say: tell } = await lookBackOn(line);
    expect(begin).toMatchObject({ harness: picked.harness, model: picked.model, resume: null });
    expect(begin.tools.map((tool) => tool.name).toSorted()).toEqual([
      "change_skill",
      "create_skill",
    ]);
    expect(JSON.stringify(begin.prompt)).toContain(words);
    expect(JSON.stringify(begin)).not.toContain(secret);
    // A step can come before the calls.
    tell(2, { ...stepOf("I look."), isLast: false });
    // One lesson is all, so nothing more is asked of the plan after it.
    tell(3, stepOf("", creates("b", name), creates("c", unique())));
    await settled(target);
    const { run, events } = await read(mira, target);
    expect(run.status).toBe("complete");
    expect(lessonsIn(events)).toMatchObject([{ name }]);
    const { usage, conversations, skills } = await stored(workspaceId);
    expect([skills.map((skill) => skill.name), usage]).toEqual([[name], []]);
    expect(conversations[0]?.lookedBackTo).toBeGreaterThan(0);
    expect(requestsAbout(words)).toHaveLength(0);
    expect(await turnsIn(workspaceId)).toEqual([]);
  });

  it("ends when its person writes again, and saves nothing that comes after", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const target = await it.ask("Look");
    await answer(line);
    const { turnId, say: tell } = await lookBackOn(line);
    await say(mira, target, "And now?");
    const next = await line.begin();
    expect(JSON.stringify(next.begin.prompt)).toContain("And now?");
    expect(next.begin.own).toBe(true);
    await vi.waitFor(() => {
      const stops = line.heard.flatMap((it) => (it.type === "stop" ? [it.turnId] : []));
      expect(stops).toContain(turnId);
    }, 10_000);
    tell(2, stepOf("", creates("b", unique())));
    next.say(2, stepOf("Now this."));
    // It looks back at all of it now.
    const later = await lookBackOn(line);
    expect(JSON.stringify(later.begin.prompt)).toContain("Now this.");
    later.say(2, stepOf("Nothing to save."));
    await settled(target, 2);
    expect((await stored(workspaceId)).skills).toEqual([]);
  });

  it("does not begin twice when the queue gives the job to two workers", async () => {
    const it = await desk();
    const { mira, workspaceId, line } = it;
    const name = unique();
    const target = await it.ask("Look");
    await answer(line);
    const { say: tell } = await lookBackOn(line);
    await unrestricted(
      (tx) => tx.$executeRaw`
        INSERT INTO pgboss.job (name, data, policy)
        SELECT name, data, policy FROM pgboss.job
        WHERE name = 'look-backs' AND data->>'conversationId' = ${target.conversationId}`,
    );
    await expect
      .poll(async () => (await jobsOf(target)).map(({ state }) => state).toSorted(), {
        timeout: 30_000,
      })
      .toEqual(["active", "completed"]);
    // The turn is still open, also for whatever cleans up behind workers that were lost.
    await unrestricted((tx) => tx.$executeRaw`SELECT purge_turns()`);
    tell(2, stepOf("", creates("b", name)));
    await settled(target, 2);
    expect(line.heard.filter(({ type }) => type === "begin")).toEqual([]);
    expect(lessonsIn((await read(mira, target)).events)).toHaveLength(1);
    await expect(skillsNamed(workspaceId, name)).resolves.toHaveLength(1);
  });
});

describe("looking back on a device that does not go on", () => {
  it("ends without a word when the device goes away, and looks back after later work", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, device, line } = it;
    const target = await it.ask("Look");
    await answer(line);
    await lookBackOn(line);
    await line.hangUp();
    await heardSecondsAgo(deviceId, 61);
    await settled(target);
    expect(await leftOf(it, target)).toEqual(untouched);
    const back = await device.dial();
    await untilOnline(mira, workspaceId, deviceId);
    await say(mira, target, "Again");
    await answer(back);
    (await lookBackOn(back)).say(2, stepOf("Nothing to save."));
    await settled(target, 2);
    expect((await stored(workspaceId)).conversations[0]?.lookedBackTo).toBeGreaterThan(0);
  });

  it.each(["limit", "extra_usage"] as const)(
    "ends without a word when the plan refuses with %s",
    async (reason) => {
      const it = await desk();
      const target = await it.ask("Look");
      await answer(it.line);
      const { say: tell } = await lookBackOn(it.line);
      const isOver = reason === "limit";
      tell(2, { kind: "refused", reason, resetsAt: null, isOver });
      if (!isOver) {
        // The last request was paid for, and the next one would be too.
        tell(3, stepOf("", creates("b", unique())));
      }
      await settled(target);
      expect(await leftOf(it, target)).toEqual(untouched);
    },
  );

  it("does not begin after an answer that was paid", async () => {
    const it = await desk();
    const target = await it.ask("Look");
    const turn = await it.line.begin();
    turn.say(2, stepOf("", search("a")));
    await it.line.next("result");
    turn.say(3, { kind: "refused", reason: "extra_usage", resetsAt: null, isOver: false });
    turn.say(4, stepOf("Costs fell."));
    await untilRun(it.mira, target, "complete");
    await settled(target);
    expect(it.line.heard.filter(({ type }) => type === "begin")).toEqual([]);
  });

  it("ends without a word when its person disconnects the device", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, line } = it;
    const target = await it.ask("Look");
    await answer(line);
    await lookBackOn(line);
    await mira.ask(endpoints.disconnectDevice, { workspaceId, deviceId }, null);
    await settled(target);
    expect(await leftOf(it, target)).toEqual(untouched);
  });

  it("asks the model of the workspace only once its person has chosen it", async () => {
    const it = await desk();
    const { mira, workspaceId, deviceId, line, company } = it;
    const words = unique();
    const target = await it.ask(words);
    const turn = await line.begin();
    turn.say(2, stepOf("", search("a")));
    await line.next("result");
    await line.hangUp();
    await heardSecondsAgo(deviceId, 61);
    await vi.waitFor(
      async () => {
        expect((await read(mira, target)).run.waitsForDevice).toBe(true);
      },
      { timeout: 20_000 },
    );
    expect(requestsAbout(words)).toHaveLength(0);
    await goOnCompany(mira, target, company);
    await untilRun(mira, target, "complete");
    await settled(target);
    const looked = requestsAbout(words).filter(({ body }) =>
      (JSON.stringify(body) ?? "").includes("Look back at the thread above."),
    );
    expect(looked).toHaveLength(1);
    expect((await stored(workspaceId)).usage).toMatchObject([{ model: "learner" }]);
  });
});

it("reads a long thread as its summary has it", async () => {
  const it = await desk();
  const { mira, line } = it;
  const target = await it.ask("Look");
  await answer(line, "The old step.");
  (await lookBackOn(line)).say(2, stepOf("Nothing to save."));
  await settled(target);
  await say(mira, target, "Again");
  (await line.begin()).say(2, { kind: "failed", reason: "too_long" });
  const summary = await line.begin();
  expect([summary.begin.own, summary.begin.tools]).toEqual([false, []]);
  summary.say(2, stepOf("The short version."));
  await answer(line);
  const { begin, say: tell } = await lookBackOn(line);
  const prompt = JSON.stringify(begin.prompt);
  expect(prompt).toContain("The short version.");
  expect(prompt).not.toContain("The old step.");
  tell(2, stepOf("Nothing to save."));
  await settled(target, 2);
});
