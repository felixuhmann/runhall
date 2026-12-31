const NAMES = 50;
const listed = new Intl.ListFormat("en", { type: "conjunction" });
/** Such as “Ana, Ben, and Mira”. */
export const listOf = (names: Array<string>) => listed.format(names);

/** Ends a sentence once, also when the words at its end bring their own full stop. */
export const ended = (sentence: string) => (/[.!?…]$/u.test(sentence) ? sentence : `${sentence}.`);

/** Says that nothing has this name, and which names there are. */
export function noneCalled(
  given: string,
  [one, many]: [
    (
      | "member"
      | "person"
      | "agent"
      | "label"
      | "stage"
      | "project"
      | "field"
      | "choice"
      | "file"
      | "column"
      | "property"
    ),
    string,
  ],
  names: Array<string>,
): string {
  const first = names.length > NAMES ? `The first ${NAMES} ${many} are` : `The ${many} are`;
  const some =
    names.length === 0 ? `There are no ${many}.` : `${first} ${listOf(names.slice(0, NAMES))}.`;
  return `There is no ${one} called “${given}”. ${some}`;
}

/** Names as someone gave them, and what `me` and `none` stand for. */
export const said = (names: Array<string>, own: Record<string, string>) =>
  names.map((name) => own[name.trim().toLowerCase()] ?? name.trim());

export const lower = (name: string) => name.trim().toLowerCase();
export const isNone = (name: string) => lower(name) === "none";
export const isAny = (name: string) => lower(name) === "any";

/**
 * The IDs of a filter as people read them. Their names are those of what was found. One of which
 * nothing was found is `one`.
 */
export function idsInWords(
  ids: Array<string>,
  found: Array<string | null>,
  { one, none }: { one: string; none: string },
): Array<string> {
  const names = [...new Set(found.flatMap((name) => name ?? []))];
  const chosen = ids.filter((id) => !isNone(id));
  return [
    ...chosen.map((_, at) => names[at] ?? one),
    ...(chosen.length < ids.length ? [none] : []),
  ];
}

export const problemsIn = ({ issues }: { issues: Array<{ message: string }> }) =>
  issues.map(({ message }) => message).join(" ");

export const NOT_FOUND = "There is no page with this ID.";

export const LINKED_ALREADY =
  "It links to this address already, with another title. Take that link away first.";
