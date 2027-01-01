import type { RoutineSuggestion } from "@company/shared";

/** So many of an agent can wait for the same people. More than that nobody decides about. */
const MOST_OPEN = 3;

const wordsOf = (name: string) => name.trim().toLowerCase();

const BECAME = {
  open: "still waits for an answer",
  added: "was added",
  dismissed: "was dismissed",
} satisfies Record<RoutineSuggestion["state"], string>;

/** Why an agent cannot suggest a routine with this name, or null when it can. */
export function whyNot(
  name: string,
  {
    routines,
    before,
    waiting,
  }: {
    routines: ReadonlyArray<{ name: string }>;
    /** An earlier suggestion with the same name. */
    before: Pick<RoutineSuggestion, "state"> | undefined;
    /** The names of those that wait for the same readers. */
    waiting: ReadonlyArray<string>;
  },
): string | null {
  if (routines.some((routine) => wordsOf(routine.name) === wordsOf(name))) {
    return `You have a routine called “${name}” already. Do not suggest it again.`;
  }
  if (before) {
    return `You suggested “${name}” before, and it ${BECAME[before.state]}. Do not suggest it again, also not under another name.`;
  }
  return waiting.length >= MOST_OPEN
    ? `${MOST_OPEN} of your suggestions still wait for an answer: ${waiting.join(", ")}. Suggest nothing more until someone added or dismissed one.`
    : null;
}
