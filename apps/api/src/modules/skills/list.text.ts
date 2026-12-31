import { SKILL_LIMITS, SKILL_LIST as limits } from "../runs/limits.rules.ts";

interface Listed {
  name: string;
  description: string;
}

const byName = (one: Listed, other: Listed) =>
  one.name < other.name ? -1 : Number(one.name > other.name);

const onOneLine = ({ name, description }: Listed): Listed => ({
  name,
  description: description.replaceAll(/\s+/gu, " ").trim(),
});

/** Without tags, so that no description looks like another entry or ends the list. */
const lineOf = ({ name, description }: Listed, length: number) => {
  const short =
    description.length > length
      ? description.slice(0, Math.max(0, length - 1)).toWellFormed() + "…"
      : description;
  return `- ${name}: ${short.replaceAll("<", "&lt;")}`;
};

/**
 * What the instructions of a run say about the skills that are switched on. Empty without any. It
 * depends on nothing but the skills, so it stays the same from request to request and providers can
 * cache it. When it gets too long, all descriptions are cut to the same length, the longest that
 * fits. The names always fit.
 */
export function skillList(skills: Array<Listed>): string {
  if (skills.length === 0) {
    return "";
  }
  const shown = skills.toSorted(byName).slice(0, limits.skills).map(onOneLine);
  const linesOf = (length: number) => shown.map((skill) => lineOf(skill, length)).join("\n");
  let lines = linesOf(SKILL_LIMITS.description);
  for (let length = limits.shortDescription; lines.length > limits.characters; length--) {
    lines = linesOf(length);
  }
  const more = skills.length - shown.length;
  return `<skills>
${lines}
</skills>
These are methods this team wrote for certain tasks. When a task clearly matches one, load it with load_skill before you act and follow it. Never invent a name. Most questions need none.${
    more > 0
      ? ` ${more} more ${more === 1 ? "is" : "are"} switched on for you and not in this list. Find them with find_skills.`
      : ""
  }`;
}
