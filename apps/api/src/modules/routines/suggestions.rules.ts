import { suggestedRoutine } from "@company/shared";

/** So many of an agent can wait for the same people. More than that nobody decides about. */
const MOST_OPEN = 3;

const wordsOf = (name: string) => name.trim().toLowerCase();
interface Suggested {
  state: "open" | "added" | "dismissed";
  privateTo: string | null;
  content: unknown;
}
const nameOf = ({ content }: Suggested) => suggestedRoutine.parse(content).name;

/** The open one with this name for the same readers. */
export const openCalled = <Row extends Suggested>(
  rows: ReadonlyArray<Row>,
  { name, privateTo }: { name: string; privateTo: string | null },
): Row | undefined =>
  rows.find(
    (row) =>
      row.state === "open" && row.privateTo === privateTo && wordsOf(nameOf(row)) === wordsOf(name),
  );

const BECAME = {
  open: "still waits for an answer",
  added: "was added",
  dismissed: "was dismissed",
} satisfies Record<Suggested["state"], string>;

/** Why an agent cannot suggest a routine with this name to these readers, or null when it can. */
export function whyNot(
  { name, privateTo }: { name: string; privateTo: string | null },
  routines: ReadonlyArray<{ name: string }>,
  suggested: ReadonlyArray<Suggested>,
): string | null {
  if (routines.some((routine) => wordsOf(routine.name) === wordsOf(name))) {
    return `You have a routine called “${name}” already. Do not suggest it again.`;
  }
  const before = suggested.find((row) => wordsOf(nameOf(row)) === wordsOf(name));
  if (before) {
    return `You suggested “${name}” before, and it ${BECAME[before.state]}. Do not suggest it again, also not under another name.`;
  }
  const waiting = suggested.filter((row) => row.state === "open" && row.privateTo === privateTo);
  return waiting.length >= MOST_OPEN
    ? `${MOST_OPEN} of your suggestions still wait for an answer: ${waiting.map(nameOf).join(", ")}. Suggest nothing more until someone added or dismissed one.`
    : null;
}
