import type { IssueFilter } from "@company/shared";
import { literal } from "../../platform/regexp.ts";
import { lower, isNone, noneCalled } from "../tools/wording.text.ts";

/** Those with this name or, when nobody has it, those with this first name. */
export function peopleCalled<Person extends { name: string }>(
  people: Array<Person>,
  given: string,
): Array<Person> {
  const wanted = given.trim().toLowerCase();
  const exact = people.filter(({ name }) => name.toLowerCase() === wanted);
  return exact.length > 0
    ? exact
    : people.filter(({ name }) => name.toLowerCase().split(/\s+/u)[0] === wanted);
}

/**
 * A text in which `@Ana` or `@Ana Rivera` names someone, as it is saved. `unclear` are the names that
 * several people have. An `@` before anything else stays as it is.
 */
export function namingIn(text: string, people: Array<{ userId: string; name: string }>) {
  const names = people
    .flatMap(({ name }) => [name, ...name.split(/\s+/u).slice(0, 1)])
    .toSorted((one, other) => other.length - one.length)
    .map(literal);
  const unclear: Array<string> = [];
  const named = new RegExp(`(?<![\\p{L}\\p{N}_])@(${names.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
  const body = text.replaceAll(named, (words, name: string) => {
    const [person, another] = peopleCalled(people, name);
    if (another) {
      unclear.push(name);
    }
    return person ? `<person:${person.userId}>` : words;
  });
  return { body, unclear };
}

/**
 * The IDs of the people with these names, or why one is not there. A name that several people have
 * stands for all of them. `me` is null where several people can write.
 */
export function filterOfPeople(
  names: Array<string>,
  people: Array<{ userId: string; name: string }>,
  me: string | null,
): IssueFilter["assignee"] | string {
  const wanted: IssueFilter["assignee"] = [];
  for (const name of names) {
    const isMe = lower(name) === "me";
    if (isMe && me === null) {
      return "Several people can write in this thread, so “me” is nobody. Give a name.";
    }
    if (isMe || isNone(name)) {
      wanted.push(isMe ? "me" : "none");
      continue;
    }
    const found = peopleCalled(people, name).map(({ userId }) => userId);
    if (found.length === 0) {
      return noneCalled(
        name,
        ["person", "people"],
        people.map((it) => it.name),
      );
    }
    wanted.push(...found);
  }
  return wanted;
}
