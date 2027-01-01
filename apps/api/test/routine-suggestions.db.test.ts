import { randomUUID } from "node:crypto";
import { api, suggestedRoutine } from "@company/shared";
import type { CreateRoutineInput, RoutineSuggestion, When } from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { outcome, problem, read, say, stored, unrestricted, untilRun, work } from "./harness.ts";
import type { Person, Target } from "./harness.ts";
import {
  addRoutine,
  allow,
  allLookedAt,
  ask,
  askFirst,
  cardOf,
  comeDue,
  doing,
  FRIDAY,
  look,
  noteContact,
  office,
  onceIn,
  PLAIN,
  remove,
  routineOf,
  runsOf,
  save,
  tell,
  told,
  troubleOf,
  untilLast,
} from "./routines.ts";
import type { Office, ToolCall } from "./routines.ts";

// What an agent proposes, and what people do with it.

beforeAll(async () => {
  await work();
  await work();
});

const NAME = "Quiet deals";
const suggest = (input: object = {}): ToolCall => ({
  name: "suggest_routine",
  input: { name: NAME, instruction: PLAIN, when: [FRIDAY], ...input },
});
const inOffice = ({ workspaceId }: Office) => ({ workspaceId });
/** What the lines of a thread say about its suggestions, and why there is none. */
const suggestedIn = async (who: Person, target: Target) =>
  (await read(who, target)).events.flatMap((event) =>
    event.kind === "result" && event.change?.kind === "suggestion" ? [event.change] : [],
  );
/** The agent suggests this in a new thread. */
async function propose(
  who: Person,
  at: Office,
  input: object = {},
  setting?: Parameters<typeof ask>[3],
) {
  const target = await ask(who, at, [suggest(input)], setting);
  await untilRun(who, target, "complete");
  const [change] = await suggestedIn(who, target);
  if (!change) {
    throw new Error("The agent did not call the tool");
  }
  return { target, text: change.text, id: change.suggestion?.id ?? "" };
}
const listed = (who: Person, at: Office) =>
  who.ask(api.routines.listSuggestions, inOffice(at), null);
const suggestion = (who: Person, at: Office, suggestionId: string) =>
  who.ask(api.routines.readSuggestion, { ...inOffice(at), suggestionId }, null);
const dismiss = (who: Person, at: Office, suggestionId: string) =>
  who.ask(api.routines.dismissSuggestion, { ...inOffice(at), suggestionId }, null);
/** What Add sends, and what the form sends after someone changed it. */
const adding = (
  { id, agent, content }: RoutineSuggestion,
  more: Partial<CreateRoutineInput> = {},
): CreateRoutineInput => {
  const { answersHere: _, ...choices } = content;
  return { ...choices, id, agentId: agent.id, ...more };
};
const add = async (who: Person, at: Office, id: string, more?: Partial<CreateRoutineInput>) =>
  who.ask(api.routines.create, inOffice(at), adding(await suggestion(who, at, id), more));
const answerTo = (who: Person, at: Office, input: CreateRoutineInput) =>
  outcome(who.call(api.routines.create, inOffice(at), input));
const routinesOf = (who: Person, at: Office) => who.ask(api.routines.list, inOffice(at), null);

describe.concurrent("a suggestion of an agent", () => {
  it("waits for a person beside the answer, and is no routine until someone adds it", async () => {
    const at = await office();
    const { target, id, text } = await propose(at.jay, at, { runs: 4 });
    expect(text).toContain("It does nothing until a person adds it.");
    // The run is over, and nothing waits in the inbox.
    expect((await stored(at.workspaceId)).requests).toEqual([]);
    const { waiting, routines } = await at.jay.ask(api.inbox.list, inOffice(at), null);
    expect([waiting, routines]).toEqual([[], []]);
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);
    await expect(unrestricted((tx) => tx.routine.count({ where: { id } }))).resolves.toBe(0);
    const shown = await suggestion(at.jay, at, id);
    expect(shown).toMatchObject({
      state: "open",
      settledBy: null,
      agent: { id: at.agentId, name: "Cleo" },
      conversationId: target.conversationId,
      content: {
        name: NAME,
        instruction: PLAIN,
        when: [FRIDAY],
        runsLeft: 4,
        isShared: false,
        answersHere: false,
      },
    });
    await expect(listed(at.jay, at)).resolves.toEqual([shown]);
    const added = await add(at.jay, at, id);
    expect(added).toMatchObject({
      id,
      name: NAME,
      instruction: PLAIN,
      runsLeft: 4,
      isShared: false,
      state: "on",
      answersIn: null,
      owners: [{ id: at.jay.id }],
    });
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({
      state: "added",
      settledBy: { id: at.jay.id, name: at.jay.name },
    });
    await expect(listed(at.jay, at)).resolves.toEqual([]);
    // A lost answer, and the same request again.
    await expect(add(at.jay, at, id)).resolves.toMatchObject({ id, revision: added.revision });
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("starts by nothing that it names, and is never in trouble", async () => {
    const at = await office();
    const soon: When = { on: "event", event: "contact_added", only: {} };
    const { id } = await propose(at.jay, at, { when: [soon, onceIn(60)] });
    await unrestricted((tx) => noteContact(tx, at, new Date()));
    await allLookedAt(at);
    await look(new Date(Date.now() + 2 * 60 * 60_000));
    await expect(runsOf(id)).resolves.toBe(0);
    await expect(troubleOf(at.jay, at, id)).resolves.toEqual([]);
    await expect(
      outcome(at.jay.call(api.routines.read, { ...inOffice(at), routineId: id }, null)),
    ).resolves.toEqual(problem(404, "not_found"));
  });

  it("belongs to whoever sees its thread, and Add says who gets it", async () => {
    const at = await office();
    const own = await propose(at.jay, at);
    await expect(listed(at.mira, at)).resolves.toEqual([]);
    for (const endpoint of [api.routines.readSuggestion, api.routines.dismissSuggestion]) {
      await expect(
        outcome(at.mira.call(endpoint, { ...inOffice(at), suggestionId: own.id }, null)),
      ).resolves.toEqual(problem(404, "not_found"));
    }
    // Its person can still choose that everyone gets it.
    await expect(add(at.jay, at, own.id, { isShared: true })).resolves.toMatchObject({
      isShared: true,
    });
    const shared = await propose(at.jay, at, { name: "Shared" }, { shared: true });
    await expect(listed(at.mira, at)).resolves.toMatchObject([
      { id: shared.id, content: { isShared: true } },
    ]);
    await expect(add(at.mira, at, shared.id)).resolves.toMatchObject({
      isShared: true,
      owners: [{ id: at.mira.id }],
    });
  });

  it("is added by one of two people who press Add at once", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at, {}, { shared: true });
    const input = adding(await suggestion(at.jay, at, id));
    const answers = await Promise.all([at.jay, at.mira].map((who) => answerTo(who, at, input)));
    expect(answers.map(([status]) => String(status)).toSorted()).toEqual(["200", "409"]);
    expect(answers.find(([status]) => status === 409)).toEqual(problem(409, "changed_elsewhere"));
    const winner = answers[0]?.[0] === 200 ? at.jay : at.mira;
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
    await expect(routineOf(at.jay, at, id)).resolves.toMatchObject({ owners: [{ id: winner.id }] });
    // Dismiss comes too late.
    await expect(dismiss(at.jay, at, id)).resolves.toMatchObject({
      state: "added",
      settledBy: { id: winner.id },
    });
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
  });

  it("can still be added from a form that was open while someone else dismissed it", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at, {}, { shared: true });
    const input = adding(await suggestion(at.jay, at, id), { name: "Quiet deals of June" });
    await expect(dismiss(at.mira, at, id)).resolves.toMatchObject({
      state: "dismissed",
      settledBy: { id: at.mira.id },
    });
    await expect(answerTo(at.jay, at, input)).resolves.toEqual([200, expect.anything()]);
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({
      state: "added",
      settledBy: { id: at.jay.id },
    });
  });

  it("comes back to its thread when it is for once, and only for whoever reads that", async () => {
    const at = await office();
    const { id, target } = await propose(at.jay, at, { when: [onceIn(60)] });
    const shown = await suggestion(at.jay, at, id);
    expect(shown.content.answersHere).toBe(true);
    await expect(answerTo(at.jay, at, adding(shown, { isShared: true }))).resolves.toEqual(
      problem(400, "invalid"),
    );
    const otherId = await at.hire("Otto");
    await expect(answerTo(at.jay, at, adding(shown, { agentId: otherId }))).resolves.toEqual(
      problem(400, "invalid"),
    );
    await expect(add(at.jay, at, id)).resolves.toMatchObject({
      answersIn: target.conversationId,
    });
  });

  it("is refused in the words of the form once its time has passed", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at, { when: [onceIn(60)] });
    const passed = onceIn(-60);
    await unrestricted(async (tx) => {
      const row = await tx.routineSuggestion.findFirstOrThrow({ where: { id } });
      const content = { ...suggestedRoutine.parse(row.content), when: [passed] };
      await tx.routineSuggestion.updateMany({ where: { id }, data: { content } });
    });
    const [status, body] = await answerTo(at.jay, at, adding(await suggestion(at.jay, at, id)));
    expect([status, JSON.parse(String(body))]).toMatchObject([
      422,
      { error: "routine_refused", field: "when" },
    ]);
    // It is still there, and the form can give another time.
    await expect(add(at.jay, at, id, { when: [FRIDAY] })).resolves.toMatchObject({ id });
  });

  it("says that what it waits for was deleted, and takes another start", async () => {
    const at = await office();
    const label = { id: randomUUID(), name: "Bug" };
    await at.mira.ask(api.labels.create, inOffice(at), label);
    const { id } = await propose(at.jay, at, {
      when: [{ on: "event", event: "issue_labeled", only: { label: "Bug" } }],
    });
    await at.mira.ask(api.labels.delete, { ...inOffice(at), labelId: label.id }, null);
    const shown = await suggestion(at.jay, at, id);
    expect(shown.content.when).toEqual([
      { on: "event", event: "issue_labeled", only: { label: { id: label.id, name: null } } },
    ]);
    const [status, body] = await answerTo(at.jay, at, adding(shown));
    expect([status, JSON.parse(String(body))]).toMatchObject([422, { field: "when" }]);
    await expect(add(at.jay, at, id, { when: [FRIDAY] })).resolves.toMatchObject({ id });
  });

  it("leaves out whoever can no longer hear of it", async () => {
    const at = await office();
    const input = { alsoHear: ["Mira Berg", "Jay"] };
    const { id } = await propose(at.mira, at, input, { shared: true });
    await expect(suggestion(at.mira, at, id)).resolves.toMatchObject({
      alsoHear: [{ name: at.jay.name }, { name: at.mira.name }],
    });
    await at.mira.ask(api.people.remove, { ...inOffice(at), userId: at.jay.id }, null);
    const shown = await suggestion(at.mira, at, id);
    expect(shown.content.alsoHear).toEqual([at.mira.id]);
    await expect(add(at.mira, at, id)).resolves.toMatchObject({
      owners: [{ id: at.mira.id }],
      alsoHear: [],
    });
  });

  it("goes with its agent", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at);
    await at.mira.ask(api.agents.delete, at.agentOf(), null);
    await expect(listed(at.jay, at)).resolves.toEqual([]);
    await expect(unrestricted((tx) => tx.routineSuggestion.count({ where: { id } }))).resolves.toBe(
      0,
    );
  });
});

describe.concurrent("an agent with an idea", () => {
  it("does not suggest what waits or was dismissed", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at);
    const again = await propose(at.jay, at, { name: "quiet DEALS " });
    expect(again).toMatchObject({ id: "" });
    expect(again.text).toContain("it still waits for an answer");
    await dismiss(at.jay, at, id);
    expect((await propose(at.jay, at)).text).toContain("it was dismissed");
  });

  it("does not suggest what a routine does", async () => {
    const at = await office();
    await addRoutine(at.jay, at, { name: "Weekly summary" });
    expect((await propose(at.jay, at, { name: "Weekly summary" })).text).toContain(
      "You have a routine called “Weekly summary” already.",
    );
  });

  it("reads what became of its ideas, and nothing of what it proposed to one person alone", async () => {
    const at = await office();
    await dismiss(at.jay, at, (await propose(at.jay, at)).id);
    const seen = async (who: Person, setting?: Parameters<typeof ask>[3]) => {
      const target = await ask(who, at, [{ name: "find_routines", input: {} }], setting);
      await untilRun(who, target, "complete");
      const { log } = await stored(at.workspaceId);
      return JSON.stringify(
        log.filter(({ conversationId }) => conversationId === target.conversationId),
      );
    };
    const [own, others, shared] = await Promise.all([
      seen(at.jay),
      seen(at.mira),
      seen(at.jay, { shared: true }),
    ]);
    expect(own).toContain(NAME);
    expect(own).toContain("dismissed");
    expect(others).not.toContain(NAME);
    expect(shared).not.toContain(NAME);
  });

  it("stops at three that nobody has answered", async () => {
    const at = await office();
    const [one] = await Promise.all(
      ["One", "Two", "Three"].map((name) => propose(at.jay, at, { name })),
    );
    const fourth = await propose(at.jay, at, { name: "Four" });
    expect(fourth).toMatchObject({ id: "" });
    expect(fourth.text).toContain("3 of your suggestions still wait");
    // They wait for Jay alone.
    expect((await propose(at.mira, at, { name: "Four" })).id).not.toBe("");
    await dismiss(at.jay, at, one?.id ?? "");
    expect((await propose(at.jay, at, { name: "Four" })).id).not.toBe("");
  });

  it("lets no two threads suggest the same or too much at once", async () => {
    const at = await office();
    const names = ["One", "One", "Two", "Two", "Three", "Three", "Four", "Four"];
    await Promise.all(names.map((name) => propose(at.jay, at, { name })));
    const open = await listed(at.jay, at);
    expect(open).toHaveLength(3);
    expect(new Set(open.map(({ content }) => content.name)).size).toBe(3);
  });

  it("remembers all of them, however many came since", async () => {
    const at = await office();
    const { id, target } = await propose(at.jay, at);
    await propose(at.jay, at, { name: "Two" });
    const old = await propose(at.jay, at, { name: "Three" });
    await unrestricted(async (tx) => {
      const { content } = await tx.routineSuggestion.findFirstOrThrow({ where: { id } });
      await tx.routineSuggestion.createMany({
        data: Array.from({ length: 100 }, (_, index) => ({
          workspaceId: at.workspaceId,
          id: randomUUID(),
          conversationId: target.conversationId,
          content: { ...suggestedRoutine.parse(content), name: `Later ${index}` },
          state: "dismissed" as const,
          settledBy: at.jay.id,
        })),
      });
    });
    expect((await propose(at.jay, at, { name: "Four" })).text).toContain(
      `still wait for an answer: ${NAME}, Two, Three.`,
    );
    await dismiss(at.jay, at, old.id);
    expect((await propose(at.jay, at, { name: "three" })).text).toContain("it was dismissed");
    // A yes in words finds it too.
    const call = save({ name: NAME, instruction: PLAIN, when: [FRIDAY] });
    await expect(tell(at.jay, at, [call])).resolves.toMatchObject([{ routine: { id } }]);
  });

  it("adds what someone agrees to in words, and the card says so", async () => {
    const at = await office();
    const { id, target } = await propose(at.jay, at);
    const call = save({ name: NAME, instruction: PLAIN, when: [FRIDAY] });
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([call])}`);
    await untilRun(at.jay, target, "complete");
    await expect(told(at.jay, target)).resolves.toMatchObject([
      { did: "created", routine: { id } },
    ]);
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({
      state: "added",
      settledBy: { id: at.jay.id },
    });
  });

  const YES = save({ name: NAME, instruction: PLAIN, when: [FRIDAY] });

  it("adds nothing twice when someone presses Add while a yes in words waits for approval", async () => {
    const at = await office();
    await askFirst(at, "save_routine");
    const { id, target } = await propose(at.jay, at);
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.jay, target, "complete");
    const card = await cardOf(at.jay, target);
    await add(at.jay, at, id);
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    const { log } = await stored(at.workspaceId);
    expect(JSON.stringify(log)).toContain(`so the routine is there: <routine:${id}>`);
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
  });

  it("saves nothing for an approval whose suggestion was added and deleted meanwhile", async () => {
    const at = await office();
    await askFirst(at, "save_routine");
    const { id, target } = await propose(at.jay, at);
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.jay, target, "complete");
    const card = await cardOf(at.jay, target);
    await add(at.jay, at, id);
    await remove(at.jay, at, id);
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    await expect(routinesOf(at.jay, at)).resolves.toEqual([]);
  });

  it("adds what someone allows, also when it was dismissed while that waited", async () => {
    const at = await office();
    await askFirst(at, "save_routine");
    const { id, target } = await propose(at.jay, at);
    await say(at.jay, target, `Yes.\nCalls: ${JSON.stringify([YES])}`);
    await untilRun(at.jay, target, "complete");
    const card = await cardOf(at.jay, target);
    await dismiss(at.jay, at, id);
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
    await expect(suggestion(at.jay, at, id)).resolves.toMatchObject({ state: "added" });
  });

  it("adds nothing twice when Add comes just before a yes in words, or with it", async () => {
    const at = await office();
    const { id } = await propose(at.jay, at);
    await add(at.jay, at, id);
    const [late] = await tell(at.jay, at, [YES]);
    expect(late).toMatchObject({ routine: null });
    expect(late?.text).toContain(`so the routine is there: <routine:${id}>`);
    await expect(routinesOf(at.jay, at)).resolves.toMatchObject([{ id }]);
    // After it was deleted, the same words add a new one.
    await remove(at.jay, at, id);
    const [anew] = await tell(at.jay, at, [YES]);
    expect(anew?.routine?.id).not.toBe(id);
    const other = await office();
    const both = await propose(other.jay, other);
    await Promise.all([add(other.jay, other, both.id), tell(other.jay, other, [YES])]);
    await expect(routinesOf(other.jay, other)).resolves.toMatchObject([{ id: both.id }]);
  });

  it("only suggests in a run, in new threads, and without a line in the inbox", async () => {
    const at = await office();
    const calls = [
      save({ name: "Mine", instruction: PLAIN, when: [FRIDAY] }),
      suggest({ answersIn: "this_thread" }),
      suggest({ when: [onceIn(60)] }),
    ];
    const id = await addRoutine(at.jay, at, { instruction: doing(...calls) });
    await comeDue(id);
    const run = await untilLast(at.jay, at, id, "done");
    const [refused] = await told(at.jay, run);
    expect(refused?.text).toContain("Suggest a new one with suggest_routine");
    const [inThread, made] = await suggestedIn(at.jay, run);
    expect(inThread?.text).toContain("Let it answer in new_threads");
    const suggestionId = made?.suggestion?.id ?? "";
    await expect(suggestion(at.jay, at, suggestionId)).resolves.toMatchObject({
      conversationId: run.conversationId,
      content: { answersHere: false, isShared: false },
    });
    await expect(routinesOf(at.jay, at)).resolves.toHaveLength(1);
    const { news, routines } = await at.jay.ask(api.inbox.list, inOffice(at), null);
    expect(routines).toEqual([]);
    expect(JSON.stringify(news)).not.toContain(run.conversationId);
    // The routine that suggested it can go. The suggestion stands in the thread, which stays.
    await remove(at.jay, at, id);
    await expect(add(at.jay, at, suggestionId)).resolves.toMatchObject({ isShared: false });
  });

  it("asks first when its rule says so, and the card has all of it", async () => {
    const at = await office();
    await askFirst(at, "suggest_routine");
    const target = await ask(at.jay, at, [suggest()]);
    await untilRun(at.jay, target, "complete");
    await expect(listed(at.jay, at)).resolves.toEqual([]);
    const card = await cardOf(at.jay, target);
    expect(card.title).toBe("Suggest a routine");
    await allow(at.jay, at, card.id);
    await untilRun(at.jay, target, "complete");
    await expect(listed(at.jay, at)).resolves.toMatchObject([{ content: { name: NAME } }]);
  });
});
