import { randomUUID } from "node:crypto";
import { api, nextTime } from "@company/shared";
import { beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  bareDevice,
  goOnCompany,
  heardSecondsAgo,
  listen,
  untilOffered,
  untilWaits,
} from "./devices.ts";
import {
  holdAnswer,
  pickModel,
  read,
  requestsAbout,
  say,
  stored,
  untilRun,
  work,
} from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  addRoutine,
  ask,
  comeDue,
  control,
  doing,
  FRIDAY,
  heard,
  office,
  PLAIN,
  routineOf,
  save,
  tell,
  told,
  untilLast,
} from "./routines.ts";
import type { Office, ToolCall } from "./routines.ts";
import { threadOf } from "./threads.ts";

beforeAll(async () => {
  await work();
  await work();
});

const routinesOf = (who: Person, at: Office) =>
  who.ask(api.routines.listOfAgent, at.agentOf(), null);

const every = (minutes: number) => [
  {
    on: "time",
    days: { week: ["monday"] },
    times: { every: minutes, from: "08:00", to: "18:00" },
  },
];

/** Everything that is stored of a thread. */
const saidIn = async (target: Target) => {
  const { conversationId } = target;
  const { log } = await stored(target.workspaceId);
  return JSON.stringify(log.filter((event) => event.conversationId === conversationId));
};

describe.concurrent("an agent that is asked for a routine", () => {
  it("adds it at once without a card, for the person of a private thread", async () => {
    const at = await office();
    await at.jay.ask(api.accounts.setTimeZone, {}, { timeZone: "Asia/Kolkata" });
    const target = await ask(at.jay, at, [
      save({
        name: "Weekly summary",
        instruction: PLAIN,
        when: [{ on: "time", days: { week: ["friday"] }, times: { at: ["16:00"] } }],
      }),
    ]);
    await untilRun(at.jay, target, "complete");
    const [change] = await told(at.jay, target);
    expect(change).toMatchObject({ did: "created", routine: { name: "Weekly summary" } });
    const [added] = await routinesOf(at.jay, at);
    expect(added).toMatchObject({
      isShared: false,
      state: "on",
      when: [{ on: "time", timeZone: "Asia/Kolkata" }],
    });
    // Friday, and 16:00 there is 10:30 in UTC all year.
    const next = new Date(added?.nextAt ?? "");
    expect([next.getUTCDay(), next.toISOString().slice(11, 16)]).toEqual([5, "10:30"]);
    expect((await stored(at.workspaceId)).requests).toEqual([]);
  });

  it("makes it for everyone from a shared thread, and says who sees it", async () => {
    const at = await office();
    const call = save({ name: "Weekly", instruction: PLAIN, when: [FRIDAY] });
    const [change] = await tell(at.jay, at, [call], { shared: true });
    expect(change?.text).toBe(
      `Created the routine “Weekly”. It runs: Fridays at 16:00, Europe/Vienna. It answers in: A new thread for each run. Next: ${change?.text.split("Next: ")[1]}`,
    );
    expect(change?.text).toContain("Who sees it and its runs: Everyone with access to Cleo.");
    await expect(routinesOf(at.mira, at)).resolves.toMatchObject([{ isShared: true }]);
    const [refused] = await tell(
      at.jay,
      at,
      [{ ...call, input: { ...call.input, who: "only_me" } }],
      {
        shared: true,
      },
    );
    expect(refused).toMatchObject({ routine: null });
    expect(refused?.text).toContain("Others read this thread");
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("hears the time zone of each start when they differ", async () => {
    const at = await office();
    const late = { ...FRIDAY, times: { at: ["18:00"] }, timeZone: "America/New_York" };
    const when = [FRIDAY, { on: "event", event: "deal_added" }, late];
    const [change] = await tell(at.jay, at, [save({ name: "Weekly", instruction: PLAIN, when })]);
    expect(change?.text).toContain(
      "It runs: Fridays at 16:00, Europe/Vienna · When a deal is added · Fridays at 18:00, America/New_York.",
    );
  });

  it("changes only what is given", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const when = [{ ...FRIDAY, times: { at: ["17:00"] } }];
    const [change] = await tell(at.jay, at, [save({ routineId: id, when })]);
    expect(change).toMatchObject({ did: "changed", routine: { id } });
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      name: "Weekly summary",
      instruction: PLAIN,
      when,
      nextAt: nextTime(when, new Date())?.toISOString(),
    });
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("keeps whom it is for, and says to add another one instead", async () => {
    const at = await office();
    for (const [who, other] of [
      ["only_me", "everyone"],
      ["everyone", "only_me"],
    ] as const) {
      const id = await addRoutine(at.jay, at, { who });
      const before = await routineOf(at.jay, at, id);
      const [refused] = await tell(at.jay, at, [
        save({ routineId: id, name: "Taken", who: other }),
      ]);
      expect(refused).toMatchObject({ routine: null });
      expect(refused?.text).toMatch(/never changes[\s\S]+Nothing was saved[\s\S]+Add a new one/u);
      await expect(routineOf(at.jay, at, id)).resolves.toEqual(before);
      // Saying again what it is already changes the rest.
      const [changed] = await tell(at.jay, at, [save({ routineId: id, name: "Same", who })]);
      expect(changed).toMatchObject({ did: "changed", routine: { id, name: "Same" } });
    }
  });

  it("leaves a paused one paused when it changes it", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const changes = await tell(at.jay, at, [
      control(id, "pause"),
      save({ routineId: id, name: "Summary" }),
    ]);
    expect(changes.map(({ did }) => did)).toEqual(["paused", "changed"]);
    expect(changes[1]?.text).toContain(
      "It is paused, so it does not run until someone resumes it.",
    );
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      name: "Summary",
      state: "paused",
      nextAt: null,
    });
  });

  it("says what is wrong with one that cannot be, and saves nothing", async () => {
    const at = await office();
    await expect(
      heard(at.jay, at, [
        save({ name: "Often", instruction: PLAIN, when: every(5) }),
        save({ name: "No time", instruction: PLAIN }),
        save({ routineId: randomUUID(), name: "Lost" }),
      ]),
    ).resolves.toMatch(
      /15[\s\S]+needs a name, an instruction and when[\s\S]+no routine with this ID/u,
    );
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);
  });

  it("finds only its own, and opens every one that its reader sees", async () => {
    const at = await office();
    const other = await at.hire("Otto");
    const id = await addRoutine(at.jay, at, { when: [FRIDAY] });
    const foreign = await addRoutine(
      at.jay,
      { ...at, agentId: other },
      { name: "Otto's", who: "everyone" },
    );
    const hidden = await addRoutine(at.mira, at, { name: "Mira's" });
    const answer = await heard(at.jay, at, [
      { name: "find_routines", input: {} },
      { name: "read_routine", input: { routineId: id } },
      { name: "read_routine", input: { routineId: hidden } },
      control(foreign, "delete"),
    ]);
    expect(answer).toContain("Fridays at 16:00, Europe/Vienna");
    expect(answer).toContain(PLAIN);
    expect(answer).not.toContain("Otto's");
    expect(answer).not.toContain("Mira's");
    expect(answer).toContain("There is no routine with this ID that you can open.");
    expect(answer.match(/You have no routine with this ID/gu)).toHaveLength(1);
    await expect(
      heard(at.jay, at, [{ name: "read_routine", input: { routineId: foreign } }]),
    ).resolves.toMatch(/Otto's[\s\S]+"agent":\s*"Otto"/u);
    await expect(routineOf(at.jay, at, foreign)).resolves.toMatchObject({ id: foreign });
  });

  it("pauses, resumes, starts, ends and deletes one", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    const did = async (...actions: Array<string>) =>
      (
        await tell(
          at.jay,
          at,
          actions.map((action) => control(id, action)),
        )
      ).map((it) => it.did);
    await expect(did("pause")).resolves.toEqual(["paused"]);
    await expect(did("resume")).resolves.toEqual(["resumed"]);
    await expect(did("run_now")).resolves.toEqual(["started"]);
    await expect(untilLast(at.jay, at, id, "done")).resolves.toMatchObject({ startedBy: "hand" });
    await expect(did("stop")).resolves.toEqual(["ended"]);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      state: "finished",
      nextAt: null,
    });
    await expect(did("delete")).resolves.toEqual(["trashed"]);
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);
  });

  it("says that a run which works is not started twice", async () => {
    const at = await office();
    const words = `Busy ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    await untilLast(at.jay, at, id, "working");
    await expect(heard(at.jay, at, [control(id, "run_now")])).resolves.toContain(
      "The last run of “Weekly summary” is not over yet. Nothing was started.",
    );
    held.release();
  });
});

const more = save({ name: "More", instruction: PLAIN, when: [FRIDAY] });
const adds = `Calls: ${JSON.stringify([more])}`;
/** Whether a tool said no, in any thread of the workspace. */
const untilRefused = ({ workspaceId }: Office) =>
  vi.waitFor(
    async () => {
      const { log } = await stored(workspaceId);
      expect(
        JSON.stringify(log.filter(({ kind }) => kind === "result")).includes(
          "you cannot add or change one here",
        ),
      ).toBe(true);
    },
    { timeout: 40_000, interval: 100 },
  );

describe.concurrent("a run of a routine", () => {
  it("cannot add or change a routine, or control another", async () => {
    const at = await office();
    const other = await addRoutine(at.jay, at, { name: "Other" });
    const id = await addRoutine(at.jay, at, {
      instruction: doing(
        save({ name: "More", instruction: PLAIN, when: [FRIDAY] }),
        save({ routineId: other, name: "Mine" }),
        control(other, "stop"),
        control(other, "delete"),
      ),
    });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    const all = await routinesOf(at.jay, at);
    expect(all.map(({ name, state }) => [name, state])).toEqual([
      ["Other", "on"],
      ["Weekly summary", "on"],
    ]);
    const said = await saidIn(run);
    expect(said.match(/you cannot add or change one here/gu)).toHaveLength(2);
    expect(said.match(/Here you can only end that routine/gu)).toHaveLength(2);
  });

  it("cannot do so through a task that it hands over, or when that has answered", async () => {
    const at = await office();
    const task = { title: "Add", task: `Task now.\n${adds}` };
    const id = await addRoutine(at.jay, at, {
      instruction: `${doing({ name: "delegate", input: { tasks: [task] } })}\nThen: ${JSON.stringify([more])}`,
    });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
    const { log } = await stored(at.workspaceId);
    const refused = log.filter(
      (event) =>
        event.kind === "result" &&
        JSON.stringify(event).includes("you cannot add or change one here"),
    );
    expect(refused).toHaveLength(2);
    expect(refused.map(({ conversationId }) => conversationId)).toContain(run.conversationId);
  });

  it("cannot do so through a thread that it starts, until a person asks there", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at, {
      instruction: doing({ name: "start_thread", input: { text: `Look.\n${adds}` } }),
    });
    await comeDue(id);
    await untilRefused(at);
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);

    const { runs, routines } = await stored(at.workspaceId);
    const own = new Set(
      routines.flatMap((routine) => routine.runs.map((run) => run.conversationId)),
    );
    const started = runs.findLast((run) => !own.has(run.conversationId));
    const target = { workspaceId: at.workspaceId, conversationId: started?.conversationId ?? "" };
    await untilRun(at.jay, target, "complete");
    await say(at.jay, target, adds);
    await vi.waitFor(async () => expect(await routinesOf(at.jay, at)).toHaveLength(2));
  });

  it("cannot do so by writing into another thread, also where a person spoke before", async () => {
    const at = await office();
    const other = await ask(at.jay, at, [], { words: "Hello. Continue.", shared: true });
    await untilRun(at.jay, other, "complete");
    const writes = (text: string) =>
      doing({
        name: "message_thread",
        input: { threadId: other.conversationId, text, wake: true },
      });
    const words = `Wait here ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: writes(words), who: "everyone" });
    // Not that of the run, whose instruction has these words too.
    const held = holdAnswer(`: ${words}`);
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
    await untilRun(at.jay, other, "running");
    await say(at.jay, other, "And June. Continue.");
    held.release();
    await untilRun(at.jay, other, "complete");

    await tell(at.jay, at, [save({ routineId: id, instruction: writes(adds) })]);
    await comeDue(id);
    await untilRefused(at);
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("cannot do so by writing into a thread that works already", async () => {
    const at = await office();
    const words = `At work ${randomUUID()}. Continue.`;
    const held = holdAnswer(words);
    const other = await ask(at.jay, at, [], { words, shared: true });
    await held.entered;
    const writes = {
      name: "message_thread",
      input: { threadId: other.conversationId, text: adds, wake: true },
    };
    const id = await addRoutine(at.jay, at, { instruction: doing(writes), who: "everyone" });
    await comeDue(id);
    await untilLast(at.jay, at, id, "done");
    held.release();
    await untilRun(at.jay, other, "complete");
    await untilRefused(at);
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("cannot do so by answering a task that a person asked for", async () => {
    const at = await office();
    const asks = {
      name: "ask_person",
      input: { questions: [{ question: "Which month?", choices: [] }] },
    };
    const task = `Task now.\nCalls: ${JSON.stringify([asks])}\nThen: ${JSON.stringify([more])}`;
    const delegate = { name: "delegate", input: { tasks: [{ title: "Ask", task }] } };
    const other = await ask(at.jay, at, [], { words: "Hello. Continue.", shared: true });
    await untilRun(at.jay, other, "complete");
    await say(at.jay, other, doing(delegate));
    const questionId = await vi.waitFor(
      async () => {
        const { requests, run } = await read(at.jay, other);
        expect(run.status).toBe("complete");
        expect(requests).toHaveLength(1);
        return requests[0]?.id;
      },
      { timeout: 40_000, interval: 100 },
    );
    const answers = { name: "tasks", input: { action: "answer", questionId, answers: ["May"] } };
    const text = `Calls: ${JSON.stringify([answers])}`;
    const writes = {
      name: "message_thread",
      input: { threadId: other.conversationId, text, wake: true },
    };
    const id = await addRoutine(at.jay, at, { instruction: doing(writes), who: "everyone" });
    await comeDue(id);
    await untilRefused(at);
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("cannot do so after a person allowed one of its calls", async () => {
    const at = await office();
    await at.mira.ask(
      api.agentTools.set,
      { ...at.agentOf(), tool: "write_page" },
      { rule: "ask", base: "on" },
    );
    const page = {
      name: "write_page",
      input: { title: "Figures", body: "None.", readers: "everyone" },
    };
    const id = await addRoutine(at.jay, at, {
      instruction: `${doing(page)}\nThen: ${JSON.stringify([more])}`,
    });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "waits");
    const [card] = (await read(at.jay, run)).requests;
    await at.jay.ask(
      api.requests.decide,
      { workspaceId: at.workspaceId, requestId: card?.id ?? "" },
      { decision: "allow", allowance: "once" },
    );
    await untilRefused(at);
    // How it went counts what it did after the card.
    await untilLast(at.jay, at, id, "done");
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("cannot do so when it goes on without the device that a person chose for it", async () => {
    const at = await office();
    const { workspaceId } = at;
    const id = await addRoutine(at.mira, at, {
      instruction: `Do it.\nThen: ${JSON.stringify([more])}`,
    });
    const { connectionId, model: name } = at.model;
    await at.mira.ask(api.models.remove, { workspaceId, connectionId }, { name });
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "failed");
    const { origin } = await listen();
    const device = await bareDevice(at.mira, workspaceId, { origin, model: "bare" });
    const line = await device.dial();
    await untilOffered(at.mira, workspaceId);
    const picked = { deviceId: device.requestId, harness: "scripted", model: "bare" } as const;
    await say(at.mira, run, null, randomUUID(), picked);
    await line.begin();
    await line.hangUp();
    await heardSecondsAgo(device.requestId, 61);
    await untilWaits(at.mira, run);
    await goOnCompany(at.mira, run, await pickModel(at.mira, workspaceId, "teammate"));
    await untilRefused(at);
    await untilLast(at.mira, at, id, "done");
    await expect(routinesOf(at.mira, at)).resolves.toHaveLength(1);
  });

  it("ends its own routine when the work is over, and still answers", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await tell(at.jay, at, [save({ routineId: id, instruction: doing(control(id, "stop")) })]);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({
      state: "finished",
      nextAt: null,
    });
    await expect(told(at.jay, run)).resolves.toMatchObject([{ did: "ended" }]);
    expect((await read(at.jay, run)).run.status).toBe("complete");
  });

  it("changes routines again once a person asks in its thread", async () => {
    const at = await office();
    const id = await addRoutine(at.jay, at);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    await say(at.jay, run, doing(save({ routineId: id, name: "Friday summary" })));
    await untilRun(at.jay, run, "complete");
    await vi.waitFor(async () =>
      expect(await told(at.jay, run)).toMatchObject([{ did: "changed" }]),
    );
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ name: "Friday summary" });
    await expect(threadOf(at.jay, run)).resolves.toMatchObject({
      routine: { id, name: "Friday summary" },
    });
  });

  it("also does so for a person who writes while it works", async () => {
    const at = await office();
    const words = `Look ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "working");
    await say(at.jay, run, adds);
    held.release();
    await untilLast(at.jay, at, id, "done");
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(2);
    expect(
      (await stored(at.workspaceId)).runs.filter(
        ({ conversationId }) => conversationId === run.conversationId,
      ),
    ).toHaveLength(1);
  });

  it("does not do so yet for words of a person that it has not seen", async () => {
    const at = await office();
    const words = `First ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: `${words}\n${adds}` });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "working");
    await held.entered;
    await say(at.jay, run, "How is it going? Continue.");
    held.release();
    await untilLast(at.jay, at, id, "done");
    await untilRefused(at);
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("hands on what a person asks for while it works as their work", async () => {
    const at = await office();
    const words = `Look ${randomUUID()}.`;
    const id = await addRoutine(at.jay, at, { instruction: words });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "working");
    await held.entered;
    const task = { title: "Add", task: `Task now.\n${adds}` };
    await say(
      at.jay,
      run,
      doing(
        { name: "start_thread", input: { text: adds } },
        { name: "delegate", input: { tasks: [task] } },
      ),
    );
    held.release();
    await vi.waitFor(async () => expect(await routinesOf(at.jay, at)).toHaveLength(3), {
      timeout: 20_000,
      interval: 100,
    });
  });

  it("hears an old instruction after a change only in the threads before it", async () => {
    const at = await office();
    const [before, after] = [`Before ${randomUUID()}.`, `After ${randomUUID()}.`];
    const id = await addRoutine(at.jay, at, { instruction: before });
    await comeDue(id);
    const first = await untilLast(at.jay, at, id, "done");
    await tell(at.jay, at, [save({ routineId: id, instruction: after })]);
    await comeDue(id);
    await vi.waitFor(async () => {
      const { runs } = await routineOf(at.jay, at, id);
      expect(runs.map(({ state }) => state)).toEqual(["done", "done"]);
    });
    const runs = requestsAbout("This is a run of your routine").map(({ body }) =>
      JSON.stringify(body),
    );
    expect(runs.filter((body) => body.includes(before))).toHaveLength(1);
    expect(runs.filter((body) => body.includes(after))).toHaveLength(1);
    const [event] = (await read(at.jay, first)).events;
    expect(event).toMatchObject({ kind: "routine", text: before });
  });
});

/** Jay writes while the agent works for Mira. Returns what was said first, too. */
async function join(at: Office, text: string, target?: Target) {
  const words = `Wait ${randomUUID()}. Continue.`;
  const held = holdAnswer(words);
  if (target) {
    await say(at.mira, target, words);
  }
  const thread = target ?? (await ask(at.mira, at, [], { words, shared: true }));
  await held.entered;
  await say(at.jay, thread, text);
  held.release();
  await untilRun(at.jay, thread, "complete");
  return { thread, words };
}

const added = (at: Office, name: string) =>
  vi.waitFor(
    async () => {
      const found = (await routinesOf(at.jay, at)).find((it) => it.name === name);
      expect(found).toBeDefined();
      return found?.id ?? "";
    },
    { timeout: 20_000, interval: 100 },
  );

/** The time zone of a new routine, and who owns the thread of its start. */
const whoseIs = async (at: Office, name: string) => {
  const id = await added(at, name);
  const { when } = await routineOf(at.jay, at, id);
  await comeDue(id);
  const { owners } = await threadOf(at.jay, await untilLast(at.jay, at, id, "done"));
  const [first] = when;
  return {
    timeZone: first && "timeZone" in first && first.timeZone,
    owners: owners.map(({ userId }) => userId),
  };
};

describe.concurrent("in a run that began for someone else, whoever asks", () => {
  const { timeZone: _, ...friday } = FRIDAY;
  const add = (name: string) => save({ name, instruction: PLAIN, when: [friday] });
  const [NEW_YORK, KOLKATA] = ["America/New_York", "Asia/Kolkata"];
  const ofJay = ({ jay }: Office) => ({ timeZone: KOLKATA, owners: [jay.id] });
  /** Mira and Jay are half a day apart. */
  async function apart() {
    const at = await office();
    await at.mira.ask(api.accounts.setTimeZone, {}, { timeZone: NEW_YORK });
    await at.jay.ask(api.accounts.setTimeZone, {}, { timeZone: KOLKATA });
    return at;
  }

  it("has the routine, in their time zone", async () => {
    const at = await apart();
    const words = `Look ${randomUUID()}.`;
    const id = await addRoutine(at.mira, at, { instruction: words, who: "everyone" });
    const held = holdAnswer(words);
    await comeDue(id);
    const run = await untilLast(at.mira, at, id, "working");
    await held.entered;
    await say(at.jay, run, doing(add("Of Jay")));
    held.release();
    await untilLast(at.jay, at, id, "done");
    expect(await whoseIs(at, "Of Jay")).toEqual(ofJay(at));
  });

  it.each([
    [
      "a task",
      (call: ToolCall) => ({
        name: "delegate",
        input: { tasks: [{ title: "Add", task: `Task now.\nCalls: ${JSON.stringify([call])}` }] },
      }),
    ],
    [
      "a thread that it starts",
      (call: ToolCall) => ({ name: "start_thread", input: { text: doing(call) } }),
    ],
    [
      "a message to another thread",
      (call: ToolCall, threadId: string) => ({
        name: "message_thread",
        input: { threadId, text: doing(call), wake: true },
      }),
    ],
  ])("has what the agent hands on in %s", async (_name, handOn) => {
    const at = await apart();
    const other = await ask(at.mira, at, [], { words: "Hello. Continue.", shared: true });
    await untilRun(at.mira, other, "complete");
    const { thread } = await join(at, doing(handOn(add("Handed on"), other.conversationId)));
    expect(await whoseIs(at, "Handed on")).toEqual(ofJay(at));
    const { runs } = await stored(at.workspaceId);
    const handed = runs.filter(
      ({ conversationId, forId }) =>
        conversationId !== thread.conversationId &&
        !(conversationId === other.conversationId && forId === at.mira.id),
    );
    expect(new Set(handed.map(({ forId }) => forId))).toEqual(new Set([at.jay.id]));
  });

  it("has what a task does after the agent answered it for them", async () => {
    const at = await apart();
    const questions = [{ question: "Which month?", choices: [] }];
    const asks = { name: "ask_person", input: { questions } };
    const task = `Task now.\nCalls: ${JSON.stringify([asks])}\nThen: ${JSON.stringify([add("After it")])}`;
    const delegate = { name: "delegate", input: { tasks: [{ title: "Ask", task }] } };
    const target = await ask(at.mira, at, [], { words: "Hello. Continue.", shared: true });
    await untilRun(at.mira, target, "complete");
    await say(at.mira, target, doing(delegate));
    const questionId = await vi.waitFor(
      async () => {
        const { requests, run } = await read(at.jay, target);
        expect(run.status).toBe("complete");
        expect(requests).toHaveLength(1);
        return requests[0]?.id;
      },
      { timeout: 40_000, interval: 100 },
    );
    const input = { action: "answer", questionId, answers: ["May"] };
    await join(at, doing({ name: "tasks", input }), target);
    expect(await whoseIs(at, "After it")).toEqual(ofJay(at));
  });

  it("has it also when they continue a paused one", async () => {
    const at = await apart();
    const find = { name: "find_routines", input: {} };
    const target = await ask(at.mira, at, [find], { words: "Then fail.", shared: true });
    await untilRun(at.mira, target, "paused");
    await say(at.jay, target, doing(add("Continued")));
    expect(await whoseIs(at, "Continued")).toEqual(ofJay(at));
  });

  it("is told their own clock, by which the tools read what the model gives", async () => {
    const at = await apart();
    const soon = new Date(Date.now() + 60 * 60_000);
    const shown = soon.toLocaleString("sv", { timeZone: KOLKATA }).slice(0, 16).replace(" ", "T");
    const once = save({
      name: "In an hour",
      instruction: PLAIN,
      when: [{ on: "once", at: shown }],
    });
    const snooze = { name: "organize_thread", input: { action: "snooze", until: shown } };
    const { thread, words } = await join(at, doing(once, snooze));
    const clocks = requestsAbout(words).map(({ body }) =>
      /in the time zone ([^,]+), which is that of ([^.]+)\./u.exec(JSON.stringify(body))?.slice(1),
    );
    expect(clocks).toEqual([
      [NEW_YORK, "Mira Berg, for whom you work now"],
      [KOLKATA, "Jay, for whom you work now"],
      [KOLKATA, "Jay, for whom you work now"],
    ]);
    soon.setSeconds(0, 0);
    const { nextAt } = await routineOf(at.jay, at, await added(at, "In an hour"));
    expect(nextAt).toBe(soon.toISOString());
    expect((await threadOf(at.jay, thread)).place).toMatchObject({
      kind: "snoozed",
      until: soon.toISOString(),
    });
  });

  it("can do only what they may do themselves", async () => {
    const at = await apart();
    const change = { what: "addStage", name: "Trial" };
    const { thread } = await join(at, doing({ name: "change_sales_settings", input: { change } }));
    expect(await saidIn(thread)).toContain("you work for neither here");
  });
});

/** A task that takes until `held` lets go of it. */
function slowTask() {
  const task = `Task ${randomUUID()}.`;
  const delegate = { name: "delegate", input: { tasks: [{ title: "Look", task }] } };
  return { delegate, held: holdAnswer(task, "task") };
}
/** What the agent does once a task or a decision comes back. */
const later = (call: ToolCall) => `Then: ${JSON.stringify([call])}`;
/** Mira owns the workspace. She asks something else and gets her answer. */
async function askBetween({ mira }: Office, target: Target) {
  await untilRun(mira, target, "complete");
  await say(mira, target, "What day is it? Continue.");
  await untilRun(mira, target, "complete");
}
const untilSaid = (target: Target, words: string) =>
  vi.waitFor(async () => expect(await saidIn(target)).toContain(words), {
    timeout: 40_000,
    interval: 100,
  });
const stagesOf = async ({ workspaceId }: Office) =>
  (await stored(workspaceId)).stages.map(({ name }) => name);

describe.concurrent("a run that goes on after someone else asked in its thread", () => {
  const change = { what: "addStage", name: "Trial" };
  const addStage = { name: "change_sales_settings", input: { change } };
  /** The agent may add stages without a card, and renames a thread only once someone allows it. */
  async function shop() {
    const at = await office();
    const rule = (tool: string, input: { rule: "on" | "ask"; base: "on" | "ask" }) =>
      at.mira.ask(api.agentTools.set, { ...at.agentOf(), tool }, input);
    await rule(addStage.name, { rule: "on", base: "ask" });
    await rule("organize_thread", { rule: "ask", base: "on" });
    return at;
  }

  it("works for whoever handed over a task, when that reports", async () => {
    const at = await shop();
    const { delegate, held } = slowTask();
    const target = await ask(at.jay, at, [delegate], { words: later(addStage), shared: true });
    await held.entered;
    await askBetween(at, target);
    held.release();
    await untilSaid(target, "you work for neither here");
    expect(await stagesOf(at)).not.toContain("Trial");
  });

  it("works for whoever asked before a card, also when someone else allows that", async () => {
    const at = await shop();
    const rename = { name: "organize_thread", input: { action: "rename", title: "Figures" } };
    const target = await ask(at.jay, at, [rename], { words: later(addStage), shared: true });
    await askBetween(at, target);
    const [card] = (await read(at.mira, target)).requests;
    const which = { workspaceId: at.workspaceId, requestId: card?.id ?? "" };
    await at.mira.ask(api.requests.decide, which, { decision: "allow", allowance: "once" });
    await untilSaid(target, "you work for neither here");
    expect(await stagesOf(at)).not.toContain("Trial");
  });

  it("stays work of a routine, which cannot plan another one", async () => {
    const at = await shop();
    const { delegate, held } = slowTask();
    const more = save({ name: "More", instruction: PLAIN, when: [FRIDAY] });
    const instruction = `${doing(delegate)}\n${later(more)}`;
    const id = await addRoutine(at.jay, at, { instruction, who: "everyone" });
    await comeDue(id);
    await held.entered;
    const run = await untilLast(at.jay, at, id, "working");
    await askBetween(at, run);
    held.release();
    await untilSaid(run, "you cannot add or change one here");
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });
});
