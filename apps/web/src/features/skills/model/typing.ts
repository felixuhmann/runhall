import { STARTED_SKILL_LIMIT } from "@company/shared";
import type { SkillSummary } from "@company/shared";

type Named = Pick<SkillSummary, "id" | "name" | "description">;

/** What someone types after `/`, up to the caret. */
const typing = /(?<=^|\s)\/([\w-]*)$/u;

/** The skill name that is being typed at the caret, and where it begins. */
export function typedAt(text: string, caret: number): { start: number; query: string } | null {
  const [token, query] = typing.exec(text.slice(0, caret)) ?? [];
  return token === undefined || query === undefined
    ? null
    : { start: caret - token.length, query: query.toLowerCase() };
}

/** Names that begin with it first, then other matches. */
export function matching<Skill extends Named>(skills: Array<Skill>, query: string): Array<Skill> {
  const rank = ({ name, description }: Named) => {
    if (name.startsWith(query)) {
      return 0;
    }
    if (name.includes(query)) {
      return 1;
    }
    return description.toLowerCase().includes(query) ? 2 : 3;
  };
  return skills
    .filter((skill) => rank(skill) < 3)
    .toSorted((one, other) => rank(one) - rank(other));
}

/** The names in a text that stand after a slash as a word of their own. */
export const namesIn = (text: string): Array<string> =>
  [...text.matchAll(/(?<=^|\s)\/([a-z0-9-]+)(?![\w/-])/gu)].map(([, name = ""]) => name);

/**
 * The skills that a message starts, by the `/name` of each. Two can have one name, and then the one
 * that was `picked` counts, or else the first. Other words with a slash say nothing.
 */
export function startedIn(
  text: string,
  skills: Array<Named>,
  picked: ReadonlyMap<string, string>,
): Array<string> {
  const ids = namesIn(text).flatMap(
    (name) => picked.get(name) ?? skills.find((skill) => skill.name === name)?.id ?? [],
  );
  return [...new Set(ids)].slice(0, STARTED_SKILL_LIMIT);
}
