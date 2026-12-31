import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { ThreadPlace } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import type { z } from "zod";
import {
  holdAfter,
  askNew,
  DAY,
  found,
  jobsOf,
  join,
  outcome,
  person,
  pickModel,
  problem,
  say,
  setBudget,
  stop,
  stored,
  unrestricted,
  untilBlocked,
  untilRun,
  usedUp,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  ago,
  cloned,
  HOUR,
  inTime,
  listOf,
  organize,
  organizing,
  pass,
  placeOf,
  PLACES,
  threadOf,
} from "./threads.ts";

let kim: Person;
let mira: Person;
let jay: Person;
let alex: Person;

beforeAll(async () => {
  [kim, mira, jay, alex] = await Promise.all([
    person("Kim"),
    person("Mira"),
    person("Jay"),
    person("Alex"),
  ]);
  await work();
});

/** Kim owns the workspace, Alex makes the helpdesk, and Mira and Jay use it like everyone. */
async function team(model = "steps-0") {
  const workspaceId = await found(kim);
  for (const member of [mira, jay, alex]) {
    await join(kim, workspaceId, member);
  }
  const picked = await pickModel(kim, workspaceId, model);
  return { workspaceId, agentId: await addAgent(workspaceId, picked), model: picked };
}
type Team = Awaited<ReturnType<typeof team>>;

type AgentInput = z.input<typeof api.agents.create.json>;

async function addAgent(
  workspaceId: string,
  model: AgentInput["model"],
  { name = "Helpdesk", reads = [] }: { name?: string; reads?: Array<string> } = {},
) {
  const agentId = randomUUID();
  const access = { kind: "public" as const, reads, edits: [] };
  const input = { skillIds: [], name, face: "🛟", instructions: "Help.", model, access };
  await (reads.length > 0 ? kim : alex).ask(api.agents.create, { workspaceId, agentId }, input);
  return agentId;
}

async function start(
  asker: Person,
  { workspaceId, agentId }: Omit<Team, "model">,
  { shared = true, question = "Who gets paid?" } = {},
): Promise<Target> {
  const target = { workspaceId, conversationId: randomUUID() };
  await asker.ask(api.conversations.ask, target, {
    files: [],
    skills: [],
    agentId,
    shared,
    question,
  });
  return target;
}

/** A thread with a finished answer. */
async function finished(asker: Person, at: Team, options?: Parameters<typeof start>[2]) {
  const target = await start(asker, at, options);
  await untilRun(asker, target, "complete");
  return target;
}

/** The owner allows next to nothing any more, so work pauses before its next step. */
const noBudget = ({ workspaceId }: Team) =>
  setBudget(kim, workspaceId, { unit: "usd", amount: 0.000001 });

const ownersOf = async (target: Target, who = kim) =>
  (await threadOf(who, target)).owners.map(({ name }) => name);
const leave = (who: Person, { workspaceId }: Target) =>
  kim.ask(api.people.remove, { workspaceId, userId: who.id }, null);

const byNumber = (one: unknown, other: unknown) => Number(one) - Number(other);

/** Holds the thread until both requests wait for it, so that neither has seen the other. */
async function together(target: Target, requests: Array<() => Promise<Response>>) {
  const sent = await unrestricted(async (tx) => {
    const { workspaceId, conversationId } = target;
    await tx.$queryRaw`
      SELECT 1 FROM "run" WHERE "workspace_id" = ${workspaceId}::uuid
        AND "conversation_id" = ${conversationId}::uuid FOR UPDATE`;
    const waiting = requests.map((request) => outcome(request()));
    await untilBlocked(tx, requests.length);
    return [Promise.all(waiting)] as const;
  });
  return sent[0];
}

describe.concurrent("a snooze", () => {
  it("stays when an agent finishes, and ends for everyone when a person writes", async () => {
    const at = await team("steps-1");
    const question = randomUUID();
    const held = holdAfter(question, "step 1");
    const target = await start(mira, at, { question });
    const until = inTime(3 * DAY);
    await organize(jay, target, { action: "snooze", until });
    const snoozed = { kind: "snoozed", until, by: "Jay" };
    await expect(placeOf(mira, at, target)).resolves.toEqual(snoozed);
    held.release();
    await untilRun(mira, target, "complete");
    for (const who of [mira, jay, alex, kim]) {
      await expect(placeOf(who, at, target)).resolves.toEqual(snoozed);
    }
    await say(alex, target, "And on Monday?");
    for (const who of [mira, jay]) {
      await expect(placeOf(who, at, target)).resolves.toEqual({ kind: "active" });
    }
  });

  // Nobody knew yet when they snoozed it, and only a person can go on from there.
  it("ends when the work pauses, whether it failed or ran out of budget", async () => {
    const at = await team("quotes-and-fails");
    const target = await start(mira, at);
    await organize(mira, target, { action: "snooze", until: inTime(3 * DAY) });
    await untilRun(mira, target, "paused");
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });

    const costly = await team("steps-2");
    const question = randomUUID();
    const held = holdAfter(question, "step 1");
    const working = await start(mira, costly, { question });
    await held.entered;
    await organize(mira, working, { action: "snooze", until: inTime(3 * DAY) });
    await noBudget(costly);
    held.release();
    const { run } = await untilRun(mira, working, "paused");
    expect(run.reason).toEqual(usedUp());
    await expect(placeOf(jay, costly, working)).resolves.toEqual({ kind: "active" });
  });

  it("stays when someone stops the work, which then waits for nobody", async () => {
    const at = await team("silent");
    const target = await start(mira, at);
    await untilRun(mira, target, "running");
    const until = inTime(DAY);
    await organize(mira, target, { action: "snooze", until });
    await stop(jay, target);
    await expect(placeOf(mira, at, target)).resolves.toEqual({
      kind: "snoozed",
      until,
      by: "Mira",
    });
  });

  it("is replaced by a later one, and needs no job to end", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const jobs = await jobsOf(target);
    await organize(mira, target, { action: "snooze", until: inTime(HOUR) });
    await organize(mira, target, { action: "snooze", until: inTime(3 * DAY) });
    await pass(target, 2 * HOUR);
    await expect(placeOf(jay, at, target)).resolves.toMatchObject({ kind: "snoozed" });
    const ends = (await threadOf(jay, target)).place;
    await pass(target, 3 * DAY);
    await expect(placeOf(jay, at, target)).resolves.toEqual({ kind: "active" });
    // It stands in the list where its snooze ended.
    const { at: since } = await threadOf(jay, target);
    expect(ends).toMatchObject({ until: new Date(Date.parse(since) + 3 * DAY).toISOString() });
    await expect(jobsOf(target)).resolves.toEqual(jobs);
  });

  it("that a message ended does not move the thread when its time comes", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await organize(mira, target, { action: "snooze", until: inTime(HOUR) });
    await say(jay, target, "Wait");
    await untilRun(mira, target, "complete");
    await pass(target, 2 * HOUR);
    const thread = await threadOf(mira, target);
    expect(thread.place).toEqual({ kind: "active" });
    expect(Date.parse(thread.at)).toBeLessThan(Date.now() - 2 * HOUR + 1);
  });

  it("begins the quiet days again when it ends", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await pass(target, 6 * DAY);
    await organize(mira, target, { action: "snooze", until: inTime(3 * DAY) });
    await pass(target, 3 * DAY + HOUR);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await pass(target, 6 * DAY);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await pass(target, DAY);
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({ kind: "settled", by: null });
  });

  it("is taken back to the one before, or to none", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const monday = inTime(3 * DAY);
    await organize(mira, target, { action: "snooze", until: monday });
    const { revision } = await organize(jay, target, { action: "snooze", until: inTime(HOUR) });
    const undo = { action: "undo", snoozedUntil: monday, base: revision } as const;
    const back = await organize(jay, target, undo);
    expect(back.place).toMatchObject({ kind: "snoozed", until: monday });
    // Sending it again changes nothing.
    await expect(organize(jay, target, undo)).resolves.toEqual(back);
    const none = await organize(mira, target, { action: "undo", snoozedUntil: null });
    expect(none.place).toEqual({ kind: "active" });
  });

  it("that has ended meanwhile is taken back to an active thread, however often", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await organize(mira, target, { action: "snooze", until: inTime(HOUR) });
    const { revision: base } = await organize(jay, target, { action: "settle" });
    await pass(target, 2 * HOUR);
    const undo = { action: "undo", snoozedUntil: inTime(-HOUR), base } as const;
    const back = await organize(jay, target, undo);
    expect(back.place).toEqual({ kind: "active" });
    await expect(organize(jay, target, undo)).resolves.toEqual(back);
  });

  it("needs a time that is still to come", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const late = organizing(mira, target, { action: "snooze", until: inTime(-1000) });
    await expect(outcome(late)).resolves.toEqual(problem(400, "invalid"));
  });

  it("is counted once when it is sent twice", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const { revision: base } = await threadOf(mira, target);
    const snooze = { action: "snooze", until: inTime(HOUR), base } as const;
    const first = await organize(mira, target, snooze);
    await expect(organize(mira, target, snooze)).resolves.toEqual(first);
  });
});

describe.concurrent("settling", () => {
  it("is refused while the agent works, and names it", async () => {
    const at = await team("silent");
    const target = await start(mira, at);
    const refused = JSON.stringify({ error: "still_working", agents: ["Helpdesk"] });
    const settling = () => outcome(organizing(jay, target, { action: "settle" }));
    await expect(settling()).resolves.toEqual([409, refused]);
    await untilRun(mira, target, "running");
    await expect(settling()).resolves.toEqual([409, refused]);
    await stop(mira, target);
    expect((await organize(jay, target, { action: "settle" })).place).toMatchObject({
      kind: "settled",
      by: "Jay",
    });
  });

  it("is refused for someone who has not seen the answer", async () => {
    const at = await team("steps-1");
    const question = randomUUID();
    const held = holdAfter(question, "step 1");
    const target = await start(mira, at, { question });
    const { revision: base } = await threadOf(jay, target);
    held.release();
    await untilRun(mira, target, "complete");
    const settling = organizing(jay, target, { action: "settle", base });
    await expect(outcome(settling)).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
  });

  it("is undone, back to active or to the snooze before", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const before = await threadOf(mira, target);
    const settled = await organize(mira, target, { action: "settle" });
    await expect(placeOf(jay, at, target)).resolves.toMatchObject({ kind: "settled", by: "Mira" });
    const undone = await organize(mira, target, {
      action: "undo",
      snoozedUntil: null,
      base: settled.revision,
    });
    // It stands where it was in the list, unlike after reopening it.
    expect(undone).toEqual({ ...before, revision: undone.revision });

    const until = inTime(DAY);
    await organize(mira, target, { action: "snooze", until });
    const { revision: base } = await organize(mira, target, { action: "settle" });
    const back = await organize(mira, target, { action: "undo", snoozedUntil: until, base });
    expect(back.place).toMatchObject({ kind: "snoozed", until });
  });

  it("cannot be undone after someone wrote", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const { revision: base } = await organize(mira, target, { action: "settle" });
    await say(jay, target, "One more thing");
    await organize(jay, target, { action: "snooze", until: inTime(DAY) });
    const undo = organizing(mira, target, { action: "undo", snoozedUntil: null, base });
    await expect(outcome(undo)).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({ kind: "snoozed" });
  });

  it("ends with a message or with Reopen, and the thread goes to the top", async () => {
    const at = await team();
    const [target, other] = [await finished(mira, at), await finished(jay, at)];
    await organize(mira, target, { action: "settle" });
    await say(jay, target, "One more thing");
    await untilRun(mira, target, "complete");
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });

    await organize(mira, other, { action: "settle" });
    await pass(other, 30 * DAY);
    await organize(jay, other, { action: "wake" });
    await expect(placeOf(mira, at, other)).resolves.toEqual({ kind: "active" });
    const { conversations } = await listOf(mira, at, "active");
    expect(conversations.map(({ id }) => id)).toEqual([
      other.conversationId,
      target.conversationId,
    ]);
  });

  it("happens by itself after seven quiet days, but not while work goes on", async () => {
    const at = await team("silent");
    const target = await start(mira, at);
    await untilRun(mira, target, "running");
    await pass(target, 8 * DAY);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await stop(mira, target);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await pass(target, 7 * DAY - HOUR);
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await pass(target, HOUR);
    await expect(placeOf(mira, at, target)).resolves.toMatchObject({ kind: "settled", by: null });
    await say(jay, target, "Still there?");
    await expect(placeOf(mira, at, target)).resolves.toEqual({ kind: "active" });
    await stop(mira, target);
  });
});

describe("where a thread stands", () => {
  const [hours, days] = [(n: number) => n * HOUR, (n: number) => n * DAY];

  /** What is stored, as time from now, and the place that has to come out. */
  const cases: Array<{
    name: string;
    quiet: number;
    aside?: { since: number; until?: number };
    run?: { status: "running" | "queued" | "paused"; since: number };
    place: ThreadPlace;
  }> = [
    { name: "something happened just now", quiet: 0, place: "active" },
    { name: "quiet for almost a week", quiet: days(7) - 60_000, place: "active" },
    { name: "quiet for a week", quiet: days(7) + 1000, place: "settled" },
    { name: "settled", quiet: 1000, aside: { since: 500 }, place: "settled" },
    { name: "settled long ago", quiet: days(40), aside: { since: days(30) }, place: "settled" },
    {
      name: "snoozed",
      quiet: hours(1),
      aside: { since: 1000, until: hours(1) },
      place: "snoozed",
    },
    {
      name: "snoozed after a long quiet time",
      quiet: days(20),
      aside: { since: days(14), until: 60_000 },
      place: "snoozed",
    },
    {
      name: "just awake after a long quiet time",
      quiet: days(20),
      aside: { since: days(14), until: -1000 },
      place: "active",
    },
    {
      name: "awake for a week",
      quiet: days(20),
      aside: { since: days(14), until: -days(7) - 1000 },
      place: "settled",
    },
    {
      name: "snoozed during work",
      quiet: hours(1),
      aside: { since: 1000, until: hours(1) },
      run: { status: "running", since: hours(1) },
      place: "snoozed",
    },
    {
      name: "settled by its own work, which goes on",
      quiet: hours(1),
      aside: { since: 1000 },
      run: { status: "running", since: hours(1) },
      place: "active",
    },
    {
      name: "work that began after it was settled",
      quiet: hours(1),
      aside: { since: 1000 },
      run: { status: "queued", since: 500 },
      place: "active",
    },
    {
      name: "work for more than a week",
      quiet: days(8),
      run: { status: "running", since: days(8) },
      place: "active",
    },
    {
      name: "paused for more than a week",
      quiet: days(8),
      run: { status: "paused", since: days(8) },
      place: "settled",
    },
  ];

  it("is the same in every list, in the counts and by itself", async () => {
    const at = await team();
    const targets = await Promise.all(
      cases.map(({ name }) => finished(mira, at, { question: name })),
    );
    await unrestricted(async (tx) => {
      for (const [index, { quiet, aside, run }] of cases.entries()) {
        const conversationId = targets[index]?.conversationId ?? "";
        await tx.conversation.updateMany({
          where: { workspaceId: at.workspaceId, id: conversationId },
          data: {
            activeAt: ago(quiet),
            ...(aside && {
              putAsideAt: ago(aside.since),
              putAsideBy: jay.id,
              snoozedUntil: aside.until === undefined ? null : ago(-aside.until),
            }),
          },
        });
        if (run) {
          await tx.run.updateMany({
            where: { workspaceId: at.workspaceId, conversationId },
            data: {
              status: run.status,
              createdAt: ago(run.since),
              ...(run.status === "paused" && { reason: "too_many_steps", pausedAt: ago(0) }),
            },
          });
        }
      }
    });
    const lists = await Promise.all(PLACES.map((place) => listOf(jay, at, place)));
    const listed = Object.fromEntries(
      lists.flatMap(({ conversations }, index) =>
        conversations.map(({ question }) => [question, PLACES[index]]),
      ),
    );
    expect(listed).toEqual(Object.fromEntries(cases.map(({ name, place }) => [name, place])));
    const alone = await Promise.all(targets.map((target) => threadOf(jay, target)));
    expect(alone.map(({ question, place }) => [question, place.kind])).toEqual(
      cases.map(({ name, place }) => [name, place]),
    );
    const [counts] = lists.map((list) => list.counts);
    for (const place of PLACES) {
      expect(counts?.[place]).toBe(cases.filter((one) => one.place === place).length);
    }
  });

  it("is in one list for all agents, with the agent, its model and only what the person sees", async () => {
    const helpdesk = await team();
    const payroll = {
      ...helpdesk,
      agentId: await addAgent(helpdesk.workspaceId, helpdesk.model, { name: "Payroll" }),
    };
    const shared = await finished(mira, helpdesk, { question: "Shared" });
    const own = await finished(mira, payroll, { question: "Hers", shared: false });
    const his = await finished(jay, helpdesk, { question: "His", shared: false });
    await organize(jay, his, { action: "settle" });
    const all = { workspaceId: helpdesk.workspaceId, agentId: null };
    const hers = await listOf(mira, all, "active");
    expect(
      hers.conversations.map(({ id, agent, model, shared: isShared, owners }) => [
        id,
        agent.name,
        model,
        isShared,
        owners.map(({ name }) => name),
      ]),
    ).toEqual([
      [own.conversationId, "Payroll", "steps-0", false, ["Mira"]],
      [shared.conversationId, "Helpdesk", "steps-0", true, ["Mira"]],
    ]);
    expect(hers.counts).toEqual({ active: 2, snoozed: 0, settled: 0 });
    expect((await listOf(jay, all, "active")).counts).toEqual({
      active: 1,
      snoozed: 0,
      settled: 1,
    });
  });

  it("is the same in the whole answer when snoozes end while it is read", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await organize(mira, target, { action: "snooze", until: inTime(DAY) });
    await cloned(target, 299);
    for (let round = 0; round < 10; round += 1) {
      // One ends in every half millisecond, also while the database reads them.
      await unrestricted(
        (tx) => tx.$executeRaw`
          UPDATE "conversation" c SET "snoozed_until" = clock_timestamp() + n * interval '0.5 ms'
          FROM (SELECT "id", row_number() OVER () AS n FROM "conversation"
            WHERE "workspace_id" = ${at.workspaceId}::uuid) numbered
          WHERE c."workspace_id" = ${at.workspaceId}::uuid AND c."id" = numbered."id"`,
      );
      const { conversations, counts } = await listOf(mira, at, "snoozed");
      expect(conversations.map(({ place }) => place.kind)).toEqual(
        conversations.map(() => "snoozed"),
      );
      expect(conversations).toHaveLength(Math.min(20, counts.snoozed));
      expect(counts.active + counts.snoozed).toBe(300);
    }
  });

  it("keeps the pages right while threads move between the lists", async () => {
    const at = await team();
    const targets: Array<Target> = [];
    for (let index = 0; index < 26; index += 1) {
      targets.push(await start(mira, at, { question: `Question ${index}` }));
    }
    await Promise.all(targets.map((target) => untilRun(mira, target, "complete")));
    const first = await listOf(mira, at, "active");
    expect([first.conversations.length, first.counts.active]).toEqual([20, 26]);
    const shown = new Set(first.conversations.map(({ id }) => id));
    const rest = targets.filter(({ conversationId }) => !shown.has(conversationId));
    const top = targets.find(({ conversationId }) => shown.has(conversationId));
    const unmoved = await listOf(mira, at, "active", first.next);
    expect(unmoved.conversations.map(({ id }) => id).toSorted()).toEqual(
      rest.map(({ conversationId }) => conversationId).toSorted(),
    );
    // One leaves from each part, and one of the second part comes to the top.
    const [gone, settled, woken] = [top, rest[0], rest[1]];
    if (!gone || !settled || !woken) {
      throw new Error("The list has no second page");
    }
    await organize(jay, gone, { action: "snooze", until: inTime(DAY) });
    await organize(jay, settled, { action: "settle" });
    await say(jay, woken, "Look at this");
    const second = await listOf(mira, at, "active", first.next);
    expect(second.next).toBeNull();
    expect(new Set(second.conversations.map(({ id }) => id))).toEqual(
      new Set(rest.slice(2).map(({ conversationId }) => conversationId)),
    );
    const again = await listOf(mira, at, "active");
    expect(again.conversations[0]?.id).toBe(woken.conversationId);
    expect(again.counts).toEqual({ active: 24, snoozed: 1, settled: 1 });
  });
});

describe.concurrent("two people at the same moment", () => {
  it("get one result, and the second hears that it saw an older thread", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const { revision: base } = await threadOf(mira, target);
    const until = inTime(DAY);
    const answers = await together(target, [
      () => mira.call(api.threads.organize, target, { action: "settle", base }),
      () => jay.call(api.threads.organize, target, { action: "snooze", until, base }),
    ]);
    const statuses = answers.map(([status]) => status);
    expect(statuses.toSorted(byNumber)).toEqual([200, 409]);
    expect(answers).toContainEqual(problem(409, "changed_elsewhere"));
    const settled = { kind: "settled", by: "Mira" };
    const snoozed = { kind: "snoozed", by: "Jay", until };
    await expect(placeOf(alex, at, target)).resolves.toMatchObject(
      statuses[0] === 200 ? settled : snoozed,
    );
    expect((await threadOf(alex, target)).revision).toBe(base + 1);
  });

  it("who both settle it both succeed", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const { revision: base } = await threadOf(mira, target);
    const settle = (who: Person) => () =>
      who.call(api.threads.organize, target, { action: "settle", base });
    const answers = await together(target, [settle(mira), settle(jay)]);
    expect(answers.map(([status]) => status)).toEqual([200, 200]);
    expect((await threadOf(alex, target)).revision).toBe(base + 1);
  });

  it("who settle and write get an active thread, whoever comes first", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const { revision: base } = await threadOf(mira, target);
    const answers = await together(target, [
      () => mira.call(api.threads.organize, target, { action: "settle", base }),
      () =>
        jay.call(api.conversations.say, target, {
          files: [],
          skills: [],
          id: randomUUID(),
          text: "One more thing",
        }),
    ]);
    expect(answers[1]?.[0]).toBe(200);
    await expect(placeOf(alex, at, target)).resolves.toEqual({ kind: "active" });
  });

  it("who rename it do not replace the name of the other unseen", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const rename = (who: Person, title: string) => () =>
      who.call(api.threads.organize, target, { action: "rename", title, base: null });
    const answers = await together(target, [rename(mira, "May"), rename(jay, "Payroll")]);
    expect(answers.map(([status]) => status).toSorted(byNumber)).toEqual([200, 409]);
    expect((await threadOf(alex, target)).title).toBe(answers[0]?.[0] === 200 ? "May" : "Payroll");
  });
});

describe.concurrent("the owners of a thread", () => {
  it("start with whoever began it, and pass on when they leave", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await expect(ownersOf(target, jay)).resolves.toEqual(["Mira"]);
    await organize(jay, target, { action: "assign", userId: jay.id });
    await organize(jay, target, { action: "assign", userId: jay.id });
    await expect(ownersOf(target)).resolves.toEqual(["Jay", "Mira"]);
    await leave(mira, target);
    await expect(ownersOf(target)).resolves.toEqual(["Jay"]);
    await leave(jay, target);
    // Alex made the helpdesk, and Kim owns the workspace.
    await expect(ownersOf(target)).resolves.toEqual(["Alex"]);
    await leave(alex, target);
    await expect(ownersOf(target)).resolves.toEqual(["Kim"]);
    const { events } = await stored(at.workspaceId);
    expect(events.filter(({ kind }) => kind === "thread.assigned")).toMatchObject([
      {
        actorId: jay.id,
        detail: { conversationId: target.conversationId, userId: jay.id, from: null },
      },
    ]);
  });

  it("pass their own place on and leave the others in theirs", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await organize(jay, target, { action: "assign", userId: jay.id });
    await organize(mira, target, { action: "assign", userId: alex.id });
    await expect(ownersOf(target)).resolves.toEqual(["Alex", "Jay"]);
    // Kim is no owner, so nobody has to go.
    await organize(kim, target, { action: "assign", userId: mira.id });
    await expect(ownersOf(target)).resolves.toEqual(["Alex", "Jay", "Mira"]);
    // Assigning says nothing about where the thread stands, and does not move it.
    expect((await threadOf(kim, target)).place).toEqual({ kind: "active" });
  });

  it("are joined by whoever takes the thread over, also when they only inherited it", async () => {
    const at = await team();
    const target = await finished(mira, at);
    await leave(mira, target);
    await expect(ownersOf(target)).resolves.toEqual(["Alex"]);
    await organize(kim, target, { action: "assign", userId: kim.id });
    await expect(ownersOf(target)).resolves.toEqual(["Alex", "Kim"]);
    await organize(alex, target, { action: "assign", userId: jay.id });
    await expect(ownersOf(target)).resolves.toEqual(["Jay", "Kim"]);
  });

  it("are only people who can open it", async () => {
    const at = await team();
    const finance = randomUUID();
    const setFinance = (people: Array<Person>) =>
      kim.ask(
        api.people.saveReadRole,
        { workspaceId: at.workspaceId, roleId: finance },
        { name: "Finance", unrestricted: false, memberIds: people.map(({ id }) => id) },
      );
    await setFinance([mira, jay]);
    const agentId = await addAgent(at.workspaceId, at.model, {
      name: "Payroll",
      reads: [finance],
    });
    const target = await finished(mira, { ...at, agentId });
    const people = await mira.ask(api.threads.listPeople, target, null);
    expect(people.map(({ name }) => name)).toEqual(["Jay", "Kim", "Mira"]);
    await expect(
      outcome(organizing(mira, target, { action: "assign", userId: alex.id })),
    ).resolves.toEqual([409, JSON.stringify({ error: "not_a_reader", people: ["Alex"] })]);
    await expect(
      outcome(organizing(mira, target, { action: "assign", userId: randomUUID() })),
    ).resolves.toEqual(problem(400, "invalid"));
    await expect(ownersOf(target)).resolves.toEqual(["Mira"]);

    await organize(jay, target, { action: "assign", userId: jay.id });
    await setFinance([jay]);
    await expect(ownersOf(target)).resolves.toEqual(["Jay"]);
    await setFinance([]);
    await expect(ownersOf(target)).resolves.toEqual(["Kim"]);
    await setFinance([mira]);
    await expect(ownersOf(target)).resolves.toEqual(["Mira"]);
  });
});

describe.concurrent("who can organize a thread", () => {
  it("is only its person in an Only me thread, which has no other owner", async () => {
    const at = await team();
    for (const target of [
      await finished(mira, at, { shared: false }),
      await askNew(mira, at.workspaceId, "Who?"),
    ]) {
      await untilRun(mira, target, "complete");
      for (const other of [jay, kim]) {
        for (const answer of [
          outcome(other.call(api.threads.read, target, null)),
          outcome(other.call(api.threads.listPeople, target, null)),
          outcome(other.call(api.threads.organize, target, { action: "settle", base: 2 })),
          outcome(
            other.call(api.threads.organize, target, { action: "rename", title: "X", base: null }),
          ),
        ]) {
          await expect(answer).resolves.toEqual(problem(404, "not_found"));
        }
      }
      for (const userId of [mira.id, jay.id]) {
        await expect(
          outcome(organizing(mira, target, { action: "assign", userId })),
        ).resolves.toEqual(problem(400, "invalid"));
      }
      const settled = await organize(mira, target, { action: "settle" });
      expect(settled).toMatchObject({ owners: [{ name: "Mira" }], place: { by: "Mira" } });
    }
  });

  it("names it for everyone, and takes the name away again", async () => {
    const at = await team();
    const target = await finished(mira, at);
    const rename = (who: Person, title: string, base: string | null) =>
      organize(who, target, { action: "rename", title, base });
    const before = await threadOf(mira, target);
    await expect(rename(jay, "  May payroll ", null)).resolves.toMatchObject({
      title: "May payroll",
    });
    await expect(threadOf(mira, target)).resolves.toEqual({ ...before, title: "May payroll" });
    // Sent again, and with a name that is not there any more.
    await rename(jay, "May payroll", null);
    const late = organizing(mira, target, { action: "rename", title: "June", base: null });
    await expect(outcome(late)).resolves.toEqual(problem(409, "changed_elsewhere"));
    await expect(rename(mira, " ", "May payroll")).resolves.toEqual(before);
    for (const title of ["x".repeat(121), "a\0b"]) {
      const refused = mira.call(api.threads.organize, target, {
        action: "rename",
        title,
        base: null,
      });
      expect((await refused).status).toBe(400);
    }
  });
});
