import type { Issue } from "@company/shared";

/** A name of a routine is shorter than a title can be. */
const LONGEST_NAME = 80;

/**
 * What a routine is told that adds this issue again and again. It reads the issue as it is then, by its
 * number, because the prefix can change.
 */
export const repeatOf = ({ number, title }: Pick<Issue, "number" | "title">) => ({
  name: title.length > LONGEST_NAME ? `${title.slice(0, LONGEST_NAME - 1).trimEnd()}…` : title,
  instruction: [
    `Create a new issue like #${number} “${title}”.`,
    `Read #${number} first, and give the new one the same title, description, priority, labels, project, deal, customer and assignee. Leave out its comments, its status and its due day.`,
    `If #${number} is gone, create the issue with only this title and say so. Otherwise say nothing.`,
  ].join(" "),
});
