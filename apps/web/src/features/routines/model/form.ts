import {
  areSameStarts,
  canStartAnytime,
  inputInWords,
  isTimed,
  planStarts,
  routineChoices,
  whensInWords,
  zoneInWords,
} from "@company/shared";
import type {
  ChangeStart,
  DeviceModel,
  Routine,
  RoutineChoices,
  SaveProblem,
  When,
  WatchableTool,
} from "@company/shared";
import type { z } from "zod";
import { sourceIdOf } from "@/features/models/model/sources";
import type { ModelSource } from "@/features/models/model/sources";
import { firstOf } from "@/features/routines/model/starts";
import { explain } from "@/lib/api/explain";
import { fieldOf } from "@/lib/api/refusal";
import { formatDayWithin } from "@/lib/format/time";

/** What the form holds. A start can lack a day or a time while someone chooses it. */
export interface RoutineValues extends Omit<RoutineChoices, "runsLeft" | "computer"> {
  /** As someone typed it. Nothing goes on until someone ends it. */
  runsLeft: string;
  /** Null for the workspace. One that was disconnected can only be exchanged. */
  computer: RoutineChoices["computer"] | "removed";
}
type RoutineField = keyof RoutineValues;
export type RoutineWords = Partial<Record<RoutineField, string>>;

export const newValues = (timeZone: string): RoutineValues => ({
  name: "",
  instruction: "",
  when: [firstOf("weekdays", { day: "", timeZone })],
  runsLeft: "",
  computer: null,
  alsoHear: [],
});

export const valuesOf = (routine: Routine): RoutineValues => ({
  name: routine.name,
  instruction: routine.instruction,
  when: routine.when,
  runsLeft: routine.runsLeft?.toString() ?? "",
  computer: routine.computer && (routine.computer.model ?? "removed"),
  alsoHear: routine.alsoHear.map(({ id }) => id),
});

const placeIn = (computer: RoutineValues["computer"]) =>
  computer && typeof computer === "object"
    ? [sourceIdOf(computer), computer.model].join()
    : computer;
const sameIds = (one: Array<string>, other: Array<string>) =>
  one.toSorted().join() === other.toSorted().join();

/** What of these differs from how the routine is now. */
export function changedIn(
  now: RoutineValues,
  changes: Partial<RoutineValues>,
): Partial<RoutineValues> {
  const { name = now.name, instruction = now.instruction, runsLeft = now.runsLeft } = changes;
  const { when = now.when, computer = now.computer, alsoHear = now.alsoHear } = changes;
  return {
    ...(name.trim() !== now.name && { name }),
    ...(instruction.trim() !== now.instruction && { instruction }),
    ...(!areSameStarts(when, now.when) && { when }),
    ...(runsLeft.trim() !== now.runsLeft && { runsLeft }),
    ...(placeIn(computer) !== placeIn(now.computer) && { computer }),
    ...(!sameIds(alsoHear, now.alsoHear) && { alsoHear }),
  };
}

/** Only a routine for one person uses their computer, and only a shared one has others who hear of it. */
export const fitting = (values: RoutineValues, isShared: boolean): RoutineValues =>
  isShared ? { ...values, computer: null } : { ...values, alsoHear: [] };

const runsOf = (text: string) => (text.trim() === "" ? null : Number(text));

/** Everything about a new one, as the API takes it. */
export const choicesOf = ({ runsLeft, computer, ...values }: RoutineValues): RoutineChoices => ({
  ...values,
  runsLeft: runsOf(runsLeft),
  computer: computer === "removed" ? null : computer,
});

/** The same for what someone changed. */
export function sentOf({
  runsLeft,
  computer,
  ...values
}: Partial<RoutineValues>): Partial<RoutineChoices> {
  return {
    ...values,
    ...(runsLeft !== undefined && { runsLeft: runsOf(runsLeft) }),
    ...(computer !== undefined && computer !== "removed" && { computer }),
  };
}

type Issues = ReadonlyArray<z.core.$ZodIssue>;
/** Of something that can be one of several, the words about the one that it nearly is. */
const wordsOf = (issues: Issues): string | undefined => {
  for (const issue of issues) {
    const inner =
      issue.code === "invalid_union" ? issue.errors.map(wordsOf).find(Boolean) : undefined;
    const isOther = issue.code === "unrecognized_keys" || issue.code === "invalid_type";
    if (inner ?? (!isOther && issue.code !== "invalid_union")) {
      return inner ?? issue.message;
    }
  }
  return undefined;
};

/** Why these cannot be saved, by field, in the words of the API. Its starts have words of their own. */
export function wordsAbout(changes: Partial<RoutineValues>): RoutineWords {
  const { error } = routineChoices.partial().safeParse(sentOf(changes));
  const words: RoutineWords = {};
  for (const issue of error?.issues ?? []) {
    const [field] = issue.path;
    if (field === "name" || field === "instruction" || field === "runsLeft") {
      words[field] ??= issue.message;
    }
  }
  return words;
}

/** What is wrong with this start by itself, such as a missing day or something that its tool needs. */
export const wordsAboutStart = (start: When, tools: Array<WatchableTool> = []) =>
  wordsOf(routineChoices.shape.when.safeParse([start]).error?.issues ?? []) ??
  (start.on === "change" ? missingIn(start, tools) : undefined);

function missingIn({ tool, input }: ChangeStart, tools: Array<WatchableTool>) {
  const missing = tools
    .find((it) => it.tool === tool)
    ?.fields.find(({ name, isRequired }) => isRequired && input[name] === undefined);
  return missing && `Fill in ${missing.title}.`;
}

const dateOf = (at: string | null) => (at === null ? null : new Date(at));

type Then = { problem: SaveProblem } | { sentence: string };

/** What the starts mean and when it runs next, or why it cannot be saved with them. */
export function thenOf(
  routine: Routine | null,
  { when, runsLeft }: Pick<RoutineValues, "when" | "runsLeft">,
  timeZone: string,
  now = new Date(),
): Then | null {
  const { data: starts } = routineChoices.shape.when.safeParse(when);
  const { data: runs } = routineChoices.shape.runsLeft.safeParse(runsOf(runsLeft));
  // The field that is wrong says so itself. One whose runs are over has zero.
  if (!starts || (runs === undefined && runsOf(runsLeft) !== 0)) {
    return null;
  }
  const isGiven = !routine || !areSameStarts(starts, routine.when) || runs !== routine.runsLeft;
  const plan = planStarts(
    routine && {
      ...routine,
      nextAt: dateOf(routine.nextAt),
      ran: dateOf(routine.ranAt),
      came: dateOf(routine.cameAt),
    },
    { when: starts, runsLeft: runs === undefined ? 0 : runs, isGiven },
    { now, timeZone },
  );
  if ("problem" in plan) {
    return plan;
  }
  const { state, nextAt } = plan;
  const zones = zonesOf(starts);
  const own = zones.some((zone) => zone !== timeZone) ? " your time" : "";
  const next =
    state !== "on"
      ? `It stays ${state}.`
      : nextAt
        ? `${routine ? "Next" : "First"} run ${nextAt <= now ? "now" : formatDayWithin(nextAt.toISOString(), now) + own}.`
        : "";
  const also = nextAt && canStartAnytime(starts) ? "It also runs each time that this happens." : "";
  return {
    sentence: [`${[whensInWords(starts), ...zones.map(zoneInWords)].join(", ")}.`, next, also]
      .filter(Boolean)
      .join(" "),
  };
}

const zonesOf = (starts: Array<When>) => [
  ...new Set(starts.flatMap((start) => (isTimed(start) ? [start.timeZone] : []))),
];

/** What its tools are asked. */
const askedIn = (starts: Array<When>) =>
  starts.flatMap((start) => (start.on === "change" && inputInWords(start)) || []);

const labels: Record<RoutineField, string> = {
  name: "Name",
  instruction: "Instruction",
  when: "When to run",
  runsLeft: "Number of runs",
  computer: "Where it runs",
  alsoHear: "Also hears about it",
};

/** What someone wrote in the form, as lines of a message to the agent. Nobody has to write it twice. */
export function inWords(
  written: Partial<RoutineValues>,
  {
    namesOf,
    computers,
  }: { namesOf: (ids: Array<string>) => string; computers: Array<ModelSource<DeviceModel>> },
): string {
  const { name, instruction, when, runsLeft, computer, alsoHear } = written;
  const said: Array<[RoutineField, string | undefined]> = [
    ["name", name?.trim()],
    ["instruction", instruction?.trim()],
    ["when", when && [whensInWords(when), ...askedIn(when), ...zonesOf(when)].join(", ")],
    ["runsLeft", runsLeft === undefined ? undefined : runsLeft.trim() || "Until someone ends it"],
    ["computer", computer === undefined ? undefined : placeOf(computer, computers)],
    ["alsoHear", alsoHear && (namesOf(alsoHear) || "Nobody else")],
  ];
  return said.flatMap(([field, text]) => (text ? [`${labels[field]}: ${text}`] : [])).join("\n");
}

function placeOf(computer: RoutineValues["computer"], computers: Array<ModelSource<DeviceModel>>) {
  if (computer === null) {
    return "In the workspace";
  }
  const source =
    computer === "removed" ? undefined : computers.find(({ id }) => id === sourceIdOf(computer));
  return source ? `On ${source.name}` : undefined;
}

/** What the server refused, at its field. Undefined for any other failure. */
export function refusedIn(error: unknown): RoutineWords | undefined {
  const { data: field } = routineChoices.keyof().safeParse(fieldOf(error));
  return field && { [field]: explain(error) };
}
