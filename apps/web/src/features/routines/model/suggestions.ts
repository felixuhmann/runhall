import { inputInWords, runsInWords, whensInZones } from "@company/shared";
import type { CreateRoutineInput, Routine, RoutineSuggestion } from "@company/shared";
import { changedIn, thenOf, valuesOf } from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { formatNames } from "@/lib/format/names";

/** What Add sends: exactly what the card shows. */
export function asSuggested({ id, agent, content }: RoutineSuggestion): CreateRoutineInput {
  const { answersHere: _, ...choices } = content;
  return { ...choices, id, agentId: agent.id };
}

/** The same in the form. */
export const valuesIn = ({ content }: RoutineSuggestion): RoutineValues => ({
  name: content.name,
  instruction: content.instruction,
  when: content.when,
  runsLeft: content.runsLeft?.toString() ?? "",
  computer: content.computer,
  alsoHear: content.alsoHear,
});

/**
 * Whether the routine has what the form sent. With the ID of a suggestion an earlier one comes back as it
 * is, such as from another window. `answersHere` is whether a thread says where it runs.
 */
export function isAsSent(
  made: Routine,
  sent: { agentId: string | null; isShared: boolean; values: RoutineValues },
  { userId, answersHere }: { userId: string; answersHere: boolean },
): boolean {
  const now = valuesOf(made);
  const values = {
    ...sent.values,
    // Whoever adds it hears of it anyway, so the routine does not name them.
    alsoHear: sent.values.alsoHear.filter((id) => id !== userId),
    ...(answersHere && { computer: now.computer }),
  };
  return (
    made.agent.id === sent.agentId &&
    made.isShared === sent.isShared &&
    Object.keys(changedIn(now, values)).length === 0
  );
}

/** Whom it is for. Nobody can change that once it is added. */
export const readersOf = ({ agent, content }: RoutineSuggestion) =>
  content.isShared ? `Everyone with access to ${agent.name}` : "Only me";

/** Why it cannot be added as it is, such as a time that has passed. */
export function problemOf({ content }: RoutineSuggestion, timeZone: string): string | null {
  const { when, runsLeft } = content;
  const then = thenOf(null, { when, runsLeft: runsLeft?.toString() ?? "" }, timeZone);
  return then && "problem" in then ? then.problem.text : null;
}

/** All that it would do, for whoever decides about it. */
export function fieldsOf(suggestion: RoutineSuggestion, timeZone: string) {
  const { instruction, when, runsLeft, computer, answersHere } = suggestion.content;
  const then = thenOf(null, { when, runsLeft: runsLeft?.toString() ?? "" }, timeZone);
  const looksAt = when.flatMap((start) => (start.on === "change" && inputInWords(start)) || []);
  return [
    { name: "Instruction", value: instruction },
    {
      name: "When to run",
      value: then && "sentence" in then ? then.sentence : whensInZones(when),
    },
    ...(looksAt.length > 0 ? [{ name: "Looks at", value: looksAt.join(" · ") }] : []),
    ...(runsLeft === null ? [] : [{ name: "How often", value: runsInWords(runsLeft) }]),
    { name: "Answers in", value: answersHere ? "This thread" : "A new thread for each run" },
    { name: "Who can use it", value: readersOf(suggestion) },
    ...(suggestion.alsoHear.length > 0
      ? [
          {
            name: "Also hears about it",
            value: formatNames(suggestion.alsoHear.map(({ name }) => name)),
          },
        ]
      : []),
    ...(computer ? [{ name: "Where it runs", value: "On your computer" }] : []),
  ];
}

/** Such as “Dismissed by you”. Null while it waits. */
export function settledText(
  { state, settledBy }: Pick<RoutineSuggestion, "state" | "settledBy">,
  userId: string,
): string | null {
  if (state === "open") {
    return null;
  }
  const by = settledBy?.id === userId ? "you" : (settledBy?.name ?? "someone");
  return `${state === "added" ? "Added" : "Dismissed"} by ${by}`;
}
