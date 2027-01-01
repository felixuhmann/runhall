import { randomUUID } from "node:crypto";
import { api, nextTime, problem as contractProblem } from "@company/shared";
import type { CreateRoutineInput, RoutineChoices, When } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { bareDevice, listen, untilOffered } from "./devices.ts";
import { join, outcome, person, problem, unrestricted, work } from "./harness.ts";
import type { Person } from "./harness.ts";
import {
  askToComeBack,
  bringForward,
  changeTo,
  comeDue,
  FRIDAY,
  heard,
  look,
  loseModel,
  makeDue,
  office,
  onceIn,
  PLAIN,
  remove,
  routineOf,
  save,
  tell,
  told,
  troubleOf,
  untilLast,
} from "./routines.ts";
import type { Office } from "./routines.ts";
import { threadOf } from "./threads.ts";

// What people do in the form, without asking an agent.

beforeAll(async () => {
  await work();
  await work();
});

const MONDAY: When = { ...FRIDAY, days: { week: ["monday"] } };
const input = (at: Office, more: Partial<CreateRoutineInput> = {}): CreateRoutineInput => ({
  id: randomUUID(),
  agentId: at.agentId,
  name: "Weekly summary",
  instruction: PLAIN,
  when: [FRIDAY],
  isShared: true,
  runsLeft: null,
  computer: null,
  alsoHear: [],
  ...more,
});
const inOffice = ({ workspaceId }: Office) => ({ workspaceId });
const add = (who: Person, at: Office, more?: Partial<CreateRoutineInput>) =>
  who.ask(api.routines.create, inOffice(at), input(at, more));
const edit = (who: Person, at: Office, routineId: string, revision: number) => ({
  to: (changes: Partial<RoutineChoices>) =>
    who.ask(api.routines.edit, { ...inOffice(at), routineId }, { revision, changes }),
  answer: (changes: Partial<RoutineChoices>) =>
    outcome(who.call(api.routines.edit, { ...inOffice(at), routineId }, { revision, changes })),
});
const refused = (field: keyof RoutineChoices, detail: string) => [
  422,
  JSON.stringify({ error: "routine_refused", detail, field }),
];
/** Someone else in the office, who can use its agent. */
async function hire(at: Office, name: string) {
  const newcomer = await person(name);
  await join(at.mira, at.workspaceId, newcomer);
  return newcomer;
}

const addLabel = (at: Office, name: string) =>
  at.mira.ask(api.labels.create, inOffice(at), { id: randomUUID(), name });
const labeled = (label: { id: string; name: string | null }): When => ({
  on: "event",
  event: "issue_labeled",
  only: { label: { id: label.id, name: label.name } },
});

describe.concurrent("a routine from the form", () => {
  it("is added once however often the request comes, and opens new threads", async () => {
    const at = await office();
    const wanted = input(at, { runsLeft: 3 });
    const added = await at.jay.ask(api.routines.create, inOffice(at), wanted);
    expect(added).toMatchObject({
      id: wanted.id,
      name: "Weekly summary",
      instruction: PLAIN,
      when: [FRIDAY],
      isShared: true,
      runsLeft: 3,
      answersIn: null,
      state: "on",
      computer: null,
      nextAt: nextTime([FRIDAY], new Date())?.toISOString(),
      owners: [{ id: at.jay.id, name: at.jay.name }],
      alsoHear: [],
    });
    await expect(at.jay.ask(api.routines.create, inOffice(at), wanted)).resolves.toEqual(added);
    await expect(at.mira.ask(api.routines.list, inOffice(at), null)).resolves.toHaveLength(1);
    // Only its person has one for Only me, so its ID says nothing to anyone else.
    const own = await add(at.jay, at, { isShared: false });
    await expect(
      outcome(at.mira.call(api.routines.create, inOffice(at), input(at, { id: own.id }))),
    ).resolves.toEqual(problem(409, "already_created"));
  });

  it("runs as one that an agent added", async () => {
    const at = await office();
    const { id } = await add(at.jay, at, { when: [onceIn(60)], isShared: false });
    await bringForward(id);
    await look();
    const { conversationId } = await untilLast(at.jay, at, id, "done");
    expect(conversationId).toEqual(expect.any(String));
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ state: "finished" });
  });

  it("needs an agent that its person can use, and a public one to be for everyone", async () => {
    const at = await office();
    const agentId = await at.hire("Otto", "private");
    const answer = (who: Person, more: Partial<CreateRoutineInput>) =>
      outcome(who.call(api.routines.create, inOffice(at), input(at, { agentId, ...more })));
    await expect(answer(at.jay, { isShared: false })).resolves.toEqual(problem(404, "not_found"));
    await expect(answer(at.mira, { isShared: true })).resolves.toEqual(problem(400, "invalid"));
    await expect(add(at.mira, at, { agentId, isShared: false })).resolves.toMatchObject({
      isShared: false,
    });
  });

  it("is refused in the words that the agent hears too", async () => {
    const at = await office();
    const when = [onceIn(-5)];
    const [status, body] = await outcome(
      at.jay.call(api.routines.create, inOffice(at), input(at, { when })),
    );
    expect(status).toBe(422);
    const answer = contractProblem.parse(JSON.parse(String(body)));
    expect(answer).toMatchObject({ error: "routine_refused", field: "when" });
    const [said] = await tell(at.jay, at, [save({ name: "Late", instruction: PLAIN, when })]);
    const detail = answer.detail ?? "";
    expect(detail).toMatch(/^It is .+ now\. Give a time after that/u);
    // A minute can pass between the two.
    expect(said?.text.replace(/^It is .+? now/u, "")).toBe(
      `${detail.replace(/^It is .+? now/u, "")} Nothing was saved.`,
    );
    await expect(at.jay.ask(api.routines.list, inOffice(at), null)).resolves.toEqual([]);
  });

  it("keeps what its starts name by ID, and refuses what is gone", async () => {
    const at = await office();
    const bug = await addLabel(at, "Bug");
    const added = await add(at.jay, at, { when: [labeled({ id: bug.id, name: "Something" })] });
    expect(added.when).toEqual([labeled(bug)]);
    await expect(
      outcome(
        at.jay.call(
          api.routines.create,
          inOffice(at),
          input(at, { when: [labeled({ id: randomUUID(), name: "Bug" })] }),
        ),
      ),
    ).resolves.toEqual(refused("when", "Something that its start names was deleted."));
  });
});

describe.concurrent("changing a routine in the form", () => {
  it("changes only what someone changed, and leaves its next time", async () => {
    const at = await office();
    const { id, revision } = await add(at.jay, at);
    // Not one of its own times. It lies ahead, because a test beside this one could start what is due.
    const nextAt = await makeDue(id, new Date(Date.now() + 60 * 60_000));
    const renamed = await edit(at.mira, at, id, revision).to({ name: "Friday summary" });
    expect(renamed).toMatchObject({
      name: "Friday summary",
      instruction: PLAIN,
      nextAt,
      revision: revision + 1,
      owners: [{ id: at.jay.id }],
    });
    const moved = await edit(at.mira, at, id, renamed.revision).to({ when: [MONDAY] });
    expect(moved).toMatchObject({
      when: [MONDAY],
      nextAt: nextTime([MONDAY], new Date())?.toISOString(),
    });
    // The clock counts down the runs, which is no change of a person.
    const counted = await edit(at.mira, at, id, moved.revision).to({ runsLeft: 3 });
    await comeDue(id);
    const after = await edit(at.mira, at, id, counted.revision).to({ instruction: "Look." });
    expect(after).toMatchObject({ runsLeft: 2, instruction: "Look." });
  });

  it("tells the second of two people, and lets them save over it", async () => {
    const at = await office();
    const { id, revision } = await add(at.jay, at);
    const [mira, jay] = [edit(at.mira, at, id, revision), edit(at.jay, at, id, revision)];
    const first = await mira.to({ name: "Mira’s name" });
    await expect(jay.answer({ name: "Jay’s name" })).resolves.toEqual(
      problem(409, "changed_elsewhere"),
    );
    // What the first one sent arrives again, and nothing is lost by it.
    await expect(mira.to({ name: "Mira’s name" })).resolves.toMatchObject({
      revision: first.revision,
    });
    await expect(
      edit(at.jay, at, id, first.revision).to({ name: "Jay’s name" }),
    ).resolves.toMatchObject({ name: "Jay’s name" });
    // An agent counts as someone else, too.
    const [told] = await tell(at.mira, at, [save({ routineId: id, name: "Cleo’s name" })]);
    expect(told).toMatchObject({ did: "changed" });
    await expect(
      edit(at.jay, at, id, first.revision + 1).answer({ name: "Late" }),
    ).resolves.toEqual(problem(409, "changed_elsewhere"));
  });

  it("is for whoever sees it, and not for one in Trash", async () => {
    const at = await office();
    const { id, revision } = await add(at.jay, at, { isShared: false });
    await expect(edit(at.mira, at, id, revision).answer({ name: "Taken" })).resolves.toEqual(
      problem(404, "not_found"),
    );
    await remove(at.jay, at, id);
    await expect(edit(at.jay, at, id, revision).answer({ name: "Late" })).resolves.toEqual(
      problem(404, "not_found"),
    );
  });

  it("works for one that answers in its thread, which goes on there", async () => {
    const at = await office();
    const { id, target } = await askToComeBack(at.jay, at);
    const { revision } = await routineOf(at.jay, at, id);
    const when = [onceIn(120)];
    const changes = { name: "Look later", instruction: "Look once more.", when };
    const changed = await edit(at.jay, at, id, revision).to(changes);
    expect(changed).toMatchObject({ ...changes, answersIn: target.conversationId });
    const computer = { deviceId: randomUUID(), harness: "claude", model: "opus" } as const;
    const [status] = await edit(at.jay, at, id, changed.revision).answer({ computer });
    expect(status).toBe(422);
  });

  it("lets a finished one run again, and leaves a paused one paused", async () => {
    const at = await office();
    const over = await add(at.jay, at);
    await changeTo(at.jay, at, over.id, "stop");
    const renamed = await edit(at.jay, at, over.id, over.revision).to({ name: "Old" });
    expect(renamed).toMatchObject({ state: "finished", nextAt: null });
    await expect(
      edit(at.jay, at, over.id, renamed.revision).to({ when: [MONDAY] }),
    ).resolves.toMatchObject({
      state: "on",
      nextAt: nextTime([MONDAY], new Date())?.toISOString(),
    });
    const waits = await add(at.jay, at);
    await changeTo(at.jay, at, waits.id, "pause");
    await expect(
      edit(at.jay, at, waits.id, waits.revision).to({ when: [MONDAY] }),
    ).resolves.toMatchObject({ state: "paused", nextAt: null, pausedBy: { id: at.jay.id } });
  });

  it("goes on once what was deleted is no longer among its starts", async () => {
    const at = await office();
    const bug = await addLabel(at, "Bug");
    const { id } = await add(at.jay, at, { when: [labeled(bug)] });
    await at.mira.ask(api.labels.delete, { ...inOffice(at), labelId: bug.id }, null);
    const stuck = await routineOf(at.jay, at, id);
    expect(stuck).toMatchObject({ state: "paused", pausedBecause: { kind: "start_gone" } });
    const { answer, to } = edit(at.jay, at, id, stuck.revision);
    await expect(answer({ when: [...stuck.when, MONDAY] })).resolves.toEqual(
      refused("when", "Something that its start names was deleted."),
    );
    // Another name repairs nothing, so it says so still.
    await expect(to({ name: "Bugs" })).resolves.toMatchObject({
      state: "paused",
      pausedBecause: { kind: "start_gone" },
    });
    await expect(
      edit(at.jay, at, id, stuck.revision + 1).to({ when: [MONDAY] }),
    ).resolves.toMatchObject({ state: "on", pausedBecause: null, trouble: [] });
    await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);
  });
});

describe.concurrent("others who hear of a routine", () => {
  it("own the threads of its runs with whoever added it, until they leave", async () => {
    const at = await office();
    const lea = await hire(at, "Lea Moser");
    const { id } = await add(at.jay, at, { alsoHear: [lea.id, at.jay.id] });
    const both = [at.jay, lea].map((who) => ({ id: who.id, name: who.name }));
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({
      owners: both,
      alsoHear: both.slice(1),
    });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    const { owners } = await threadOf(at.mira, run);
    expect(owners.map(({ userId }) => userId).toSorted()).toEqual([at.jay.id, lea.id].toSorted());

    await loseModel(at);
    await comeDue(id);
    await untilLast(at.jay, at, id, "failed");
    await expect(troubleOf(lea, at, id)).resolves.toMatchObject([{ kind: "failed" }]);
    await expect(troubleOf(at.jay, at, id)).resolves.toMatchObject([{ kind: "failed" }]);
    await expect(troubleOf(at.mira, at, id)).resolves.toEqual([]);

    // Whoever stays hears of it, whichever of them goes.
    await at.mira.ask(api.people.remove, { ...inOffice(at), userId: at.jay.id }, null);
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({ owners: both.slice(1) });
    await at.mira.ask(api.people.remove, { ...inOffice(at), userId: lea.id }, null);
    await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({
      owners: [{ id: at.mira.id }],
      alsoHear: [],
    });
    await expect(troubleOf(at.mira, at, id)).resolves.toMatchObject([{ kind: "failed" }]);
  });

  it("can be nobody for Only me, and nobody without access to the agent", async () => {
    const at = await office();
    const answer = (more: Partial<CreateRoutineInput>) =>
      outcome(at.jay.call(api.routines.create, inOffice(at), input(at, more)));
    await expect(answer({ isShared: false, alsoHear: [at.mira.id] })).resolves.toEqual(
      refused("alsoHear", "Nobody else can hear of a routine for one person."),
    );
    const stranger = await person("Kim");
    await expect(answer({ alsoHear: [stranger.id] })).resolves.toEqual(
      refused("alsoHear", "Someone whom you chose cannot use this agent."),
    );
  });

  it("are named to the agent, which reads and changes them", async () => {
    const at = await office();
    const lea = await hire(at, "Lea Moser");
    const more = { name: "Weekly", instruction: PLAIN, when: [FRIDAY], who: "everyone" };
    const [added] = await tell(at.jay, at, [save({ ...more, alsoHear: ["Lea", "me"] })]);
    expect(added?.text).toContain("Also hears about it: Lea Moser.");
    const id = added?.routine?.id ?? "";
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ alsoHear: [{ id: lea.id }] });
    const seen = await heard(at.jay, at, [{ name: "read_routine", input: { routineId: id } }]);
    expect(seen).toContain("Lea Moser");

    const [renamed, lost, none] = await tell(at.jay, at, [
      save({ routineId: id, name: "Summary" }),
      save({ routineId: id, alsoHear: ["Nobody"] }),
      save({ routineId: id, alsoHear: [] }),
    ]);
    expect(renamed?.text).toContain("Also hears about it: Lea Moser.");
    expect(lost).toMatchObject({ routine: null });
    expect(lost?.text).toContain("Nothing was saved.");
    expect(none?.text).not.toContain("Also hears about it");
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ alsoHear: [] });
    const [own] = await tell(at.jay, at, [
      save({ ...more, who: "only_me", alsoHear: ["Lea Moser"] }),
    ]);
    expect(own?.text).toBe("Nobody else can hear of a routine for one person. Nothing was saved.");
  });

  it("own the thread in which a routine answers from then on", async () => {
    const at = await office();
    const lea = await hire(at, "Lea Moser");
    const { id, target } = await askToComeBack(at.jay, at, {}, { shared: true });
    const { revision } = await routineOf(at.jay, at, id);
    await edit(at.jay, at, id, revision).to({ alsoHear: [lea.id] });
    const { owners } = await threadOf(at.jay, target);
    expect(owners.map(({ userId }) => userId).toSorted()).toEqual([at.jay.id, lea.id].toSorted());
    await expect(told(at.jay, target)).resolves.toHaveLength(1);
  });
});

it("runs on the computer of its person when they choose it, and only on a model it offers", async () => {
  const at = await office();
  const { origin } = await listen();
  const device = await bareDevice(at.mira, at.workspaceId, { origin, model: "bare" });
  await device.dial();
  await untilOffered(at.mira, at.workspaceId);
  const computer = { deviceId: device.requestId, harness: "scripted", model: "bare" } as const;
  const wanted = { isShared: false, computer };
  const { id, revision } = await add(at.mira, at, wanted);
  await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({
    computer: { model: computer },
  });
  const answer = (who: Person, more: Partial<CreateRoutineInput>) =>
    outcome(who.call(api.routines.create, inOffice(at), input(at, { ...wanted, ...more })));
  const none = refused("computer", "Your computer does not offer this model now.");
  await expect(answer(at.mira, { computer: { ...computer, model: "other" } })).resolves.toEqual(
    none,
  );
  await expect(answer(at.jay, {})).resolves.toEqual(none);
  await expect(answer(at.mira, { isShared: true })).resolves.toEqual(
    refused("computer", "A routine for everyone cannot run on the computer of one person."),
  );
  // Once it is gone, its runs fail until someone chooses the workspace or another one.
  await unrestricted((tx) => tx.device.deleteMany({ where: { id: device.requestId } }));
  await expect(routineOf(at.mira, at, id)).resolves.toMatchObject({
    computer: { name: null, model: null },
  });
  await expect(edit(at.mira, at, id, revision).to({ computer: null })).resolves.toMatchObject({
    computer: null,
  });
});
