import {
  chosenTools,
  GONE_START,
  inputInWords,
  looksTwice,
  NO_RUN_LEFT,
  routineChoices,
  runsInWords,
  SAME_LOOK,
  whensInZones,
} from "@company/shared";
import type { RequestContent, RoutineChoices, SaveProblem, When } from "@company/shared";
import { z } from "zod";
import { chosenWith } from "../connections/access.service.ts";
import { isOnDevice } from "../devices/devices.rules.ts";
import { pickedModel } from "../models/picked-model.rules.ts";
import { refused } from "../tools/plan.ts";
import type { Bringing, Call } from "../tools/tool.ts";
import { peopleCalled } from "../workspaces/people-by-name.rules.ts";
import { calledWhen, oneCalled } from "./events.rules.ts";
import { startsCalled } from "./events.service.ts";
import type { RoutineRow } from "./routines.repository.ts";
import { computerOf } from "./routines.rules.ts";
import { ONLY_THEIRS } from "./routines.text.ts";
import type { Given } from "./save.service.ts";
import { changeStartsIn } from "./watches.rules.ts";
import { firstLooks } from "./watches.service.ts";
import type { FirstLook } from "./watches.service.ts";

const OTHER_PEOPLE =
  "Who a routine is for is chosen when it is added and never changes. Nothing was saved. Add a new one for whom the person wants, and delete this one if they want that.";

const OTHER_PLACE =
  "Where a routine answers is chosen when it is added and never changes. Nothing was saved. Add a new one that answers where the person wants, and delete this one if they want that.";

const settings = routineChoices.shape;

/** What an agent gives, with the names of what it means. */
export const askedInput = z.object({
  name: settings.name.optional(),
  instruction: settings.instruction.optional(),
  when: z.array(calledWhen).min(1).max(8).optional(),
  /** Null runs until it is ended. */
  runs: settings.runsLeft.optional(),
  answersIn: z.enum(["this_thread", "new_threads"]).optional(),
  who: z.enum(["only_me", "everyone"]).optional(),
  where: z.enum(["this_computer", "workspace"]).optional(),
  alsoHear: z.array(z.string().trim().min(1)).max(50).optional(),
});

/** What the agent should tell the person, because a run would not say it before it fails. */
export async function warningsFor(
  call: Call,
  { answersIn, isOnComputer }: { answersIn: string | null; isOnComputer: boolean },
): Promise<Array<string>> {
  const { records, job, onDevice } = call;
  const agent = await records.agents.agentOf(job.runId);
  const [usable] = await records.agents.usable(call.agentId);
  const { accounts } = agent
    ? await chosenWith(records, agent, chosenTools.parse(agent.tools))
    : { accounts: [] };
  const signedOut = accounts.flatMap(({ name, connected }) => (connected ? [] : [name]));
  return [
    ...(signedOut.length > 0
      ? [`Not signed in, so its runs cannot use them: ${signedOut.join(", ")}.`]
      : []),
    ...(isOnComputer
      ? [
          "Its runs use the computer of this person and their plan. While it is off, a run waits for it, and a run that still waits when the next time comes is missed.",
        ]
      : usable && !answersIn && !pickedModel(usable)
        ? ["This agent has no model in the workspace, so each run fails until someone chooses one."]
        : onDevice && !answersIn
          ? ["Its runs use the model of this agent in the workspace, and not this computer."]
          : []),
  ];
}

type Asked = Omit<z.output<typeof askedInput>, "when"> & { when?: Array<When> | undefined };

/**
 * The thread it answers in, or why it cannot be that. One with a single run comes back to where someone
 * asked for it. `isWork` is whether no person reads this thread: it is a task or a run of a routine.
 */
function placeFor(
  { job }: Call,
  old: RoutineRow | undefined,
  { answersIn, when: starts, runs }: Asked,
  isWork: boolean,
): { answersIn: string | null } | string {
  const asked = answersIn && (answersIn === "this_thread" ? job.conversationId : null);
  if (old) {
    return asked === undefined || asked === old.answersIn ? old : OTHER_PLACE;
  }
  if (asked && isWork) {
    return "This is a task or a run, and nobody would see an answer here later. Let it answer in new_threads. Nothing was saved.";
  }
  const isOnce = runs === 1 || (starts?.length === 1 && starts[0]?.on === "once");
  return {
    answersIn: asked === undefined && isOnce && !isWork ? job.conversationId : (asked ?? null),
  };
}

/** The only person who reads the thread of this call, or null. */
export const onlyReaderOf = ({ reader }: Call) =>
  "userId" in reader ? reader.userId : reader.privateTo;

/** The only person who has it, null for everyone, or why it cannot be for them. */
function privateToOf(
  call: Call,
  old: RoutineRow | undefined,
  { who }: Asked,
  answersIn: string | null,
): { privateTo: string | null } | string {
  const person = onlyReaderOf(call);
  const isShared = old ? old.privateTo === null : who ? who === "everyone" : person === null;
  if (who && isShared !== (who === "everyone")) {
    return OTHER_PEOPLE;
  }
  if (isShared && "userId" in call.reader) {
    return "You are a private agent, so only the person you work for can have your routines. Nothing was saved.";
  }
  if (!isShared && person === null) {
    return "Others read this thread, so the routine cannot be for one person only. They can ask you in an Only me thread. Nothing was saved.";
  }
  if (!old && answersIn && isShared !== (person === null)) {
    return "It answers in one thread, so it has to be for whoever reads that. Change who, or let it answer in new_threads. Nothing was saved.";
  }
  return { privateTo: isShared ? null : person };
}

/** The IDs of these people, or why one cannot be meant. The words “me” mean whoever asks. */
async function calledPeople(
  { records, agentId }: Call,
  old: RoutineRow | undefined,
  { names, personId }: { names: Array<string>; personId: string },
): Promise<Array<string> | string> {
  const able = await records.threads.people(agentId);
  const people = [
    ...able.map(({ userId, name }) => ({ id: userId, name })),
    // They stay when the agent names them all again, also one who cannot use it now.
    ...(old?.alsoHear ?? []).filter(({ id }) => !able.some(({ userId }) => userId === id)),
  ];
  const ids: Array<string> = [];
  for (const name of names) {
    const found =
      name.toLowerCase() === "me" ? [{ id: personId, name }] : peopleCalled(people, name);
    const person = oneCalled(name, found, ["person", "people"], people);
    if (typeof person === "string") {
      return person;
    }
    ids.push(person.id);
  }
  return ids;
}

/** Where its runs answer, for a card and for the agent. */
export const placeInWords = (answersIn: string | null, job: Call["job"]) =>
  answersIn === null
    ? "A new thread for each run"
    : answersIn === job.conversationId
      ? "This thread"
      : "The same thread as before";

/**
 * The computer that the new threads of its runs use, undefined where it stays, or why they cannot use
 * one. One that a person asks for where it works on their computer stays there, because the workspace
 * pays for nothing they did not choose.
 */
async function computerFor(
  { records, job }: Call,
  old: RoutineRow | undefined,
  privateTo: string | null,
  where: Asked["where"],
): Promise<RoutineChoices["computer"] | undefined | string> {
  if (where === "workspace") {
    return null;
  }
  if (privateTo === null) {
    return where
      ? "A routine for everyone cannot run on the computer of one person. Nothing was saved."
      : null;
  }
  if (old && !where) {
    return undefined;
  }
  const model = (await records.threads.thread(job.conversationId))?.model;
  if (isOnDevice(model)) {
    return model;
  }
  return where
    ? "This thread does not run on a computer of this person. They can ask you in a thread that does. Nothing was saved."
    : null;
}

/** Whether it answers in a thread that is on a computer, or why it cannot run where someone wants. */
async function threadIsOnComputer({ records }: Call, answersIn: string, where: Asked["where"]) {
  const isOnComputer = isOnDevice((await records.threads.thread(answersIn))?.model);
  return where && isOnComputer !== (where === "this_computer")
    ? "A routine that answers in a thread runs where that thread does. Leave where out. Nothing was saved."
    : isOnComputer;
}

/** The same words as in the form, and what an agent has to give. */
export const problemInWords = ({ text }: SaveProblem) =>
  [
    text,
    ...(text === GONE_START ? ["Give when too."] : text === NO_RUN_LEFT ? ["Give runs too."] : []),
    "Nothing was saved.",
  ].join(" ");

/** What the person chose, with IDs and with what follows from this thread, or why it cannot be. */
export async function chosenIn(
  call: Call,
  old: RoutineRow | undefined,
  { personId, timeZone, isRun }: { personId: string; timeZone: string; isRun: boolean },
  { when: called, ...others }: z.output<typeof askedInput>,
): Promise<
  | { given: Given; privateTo: string | null; answersIn: string | null; isOnComputer: boolean }
  | string
> {
  const { records, job } = call;
  const when = await startsCalled(call, called, timeZone);
  if (typeof when === "string") {
    return `${when} Nothing was saved.`;
  }
  const asked: Asked = { ...others, when };
  const { name, instruction, runs: runsLeft, where, alsoHear: names } = asked;
  const isWork = isRun || (await records.tasks.of(job.conversationId)) !== null;
  const place = placeFor(call, old, asked, isWork);
  if (typeof place === "string") {
    return place;
  }
  const { answersIn } = place;
  const people = privateToOf(call, old, asked, answersIn);
  if (typeof people === "string") {
    return people;
  }
  const { privateTo } = people;
  if (privateTo !== null && names && names.length > 0) {
    return `${ONLY_THEIRS} Nothing was saved.`;
  }
  const alsoHear = names && (await calledPeople(call, old, { names, personId }));
  if (typeof alsoHear === "string") {
    return `${alsoHear} Nothing was saved.`;
  }
  const inThread = answersIn && (await threadIsOnComputer(call, answersIn, where));
  if (typeof inThread === "string") {
    return inThread;
  }
  const computer = answersIn ? undefined : await computerFor(call, old, privateTo, where);
  if (typeof computer === "string") {
    return computer;
  }
  const given = { name, instruction, when, runsLeft, computer, alsoHear };
  const isOnComputer =
    computer !== undefined ? computer !== null : !!old && computerOf(old) !== null;
  return { given, privateTo, answersIn, isOnComputer: inThread ?? isOnComputer };
}

/** All that a new one needs, or null. */
export const complete = ({ name, instruction, when, ...others }: Given): RoutineChoices | null =>
  name && instruction && when
    ? {
        name,
        instruction,
        when,
        runsLeft: others.runsLeft ?? null,
        computer: others.computer ?? null,
        alsoHear: others.alsoHear ?? [],
      }
    : null;

/** Whom it is for. It says so also before anyone added it. */
export async function readersInWords(
  { records, job }: Call,
  privateTo: string | null,
): Promise<string> {
  const agent = await records.agents.agentOf(job.runId);
  return privateTo === null ? `Everyone with access to ${agent?.name ?? "it"}` : "Only me";
}

/** What a person sees of it before they allow the call. */
export function cardContent(
  {
    name,
    instruction,
    when,
    runsLeft,
  }: Pick<RoutineChoices, "name" | "instruction" | "when"> & { runsLeft: number | null },
  {
    place,
    who,
    others,
    isOnComputer,
  }: { place: string; who: string; others: string; isOnComputer: boolean },
): RequestContent {
  const inputs = changeStartsIn(when).map(inputInWords).filter(Boolean);
  return {
    kind: "fields",
    fields: [
      { name: "Name", value: name },
      { name: "Instruction", value: instruction },
      { name: "When to run", value: whensInZones(when) },
      ...(inputs.length > 0 ? [{ name: "Looks at", value: inputs.join(" · ") }] : []),
      ...(runsLeft === null ? [] : [{ name: "How often", value: runsInWords(runsLeft) }]),
      { name: "Answers in", value: place },
      { name: "Who can use it", value: who },
      ...(others ? [{ name: "Also hears about it", value: others }] : []),
      ...(isOnComputer ? [{ name: "Where it runs", value: "On the computer of its person" }] : []),
    ],
  };
}

/** The first looks of what it would watch, or why Runhall cannot look so. */
export async function looksFor(
  { runtime, reader, job: { workspaceId }, agentId, signal }: Bringing,
  {
    routineId,
    when = [],
  }: Pick<z.output<typeof askedInput>, "when"> & { routineId?: string | undefined },
): Promise<Array<FirstLook> | string> {
  const starts = when.filter((start) => start.on === "change");
  if (looksTwice(starts)) {
    return refused(SAME_LOOK);
  }
  const place = { workspaceId, agentId, reader, routineId: routineId ?? null };
  const looks = await firstLooks(runtime, place, starts, { signal });
  return "reason" in looks
    ? refused(`Runhall cannot look with ${looks.tool}: ${looks.reason}`)
    : looks;
}
