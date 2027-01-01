import type { Issue } from "@company/shared";

/** A name of a routine is shorter than a title can be. */
const LONGEST_NAME = 80;

/** An emoji is several characters long, and half of one is no text. */
function shortened(title: string) {
  if (title.length <= LONGEST_NAME) {
    return title;
  }
  let start = "";
  for (const { segment } of new Intl.Segmenter().segment(title)) {
    if (start.length + segment.length >= LONGEST_NAME) {
      break;
    }
    start += segment;
  }
  return `${start.trimEnd()}…`;
}

/**
 * What a routine is told that adds this issue again and again. It reads the issue as it is then, by its
 * number, because the prefix can change.
 */
export const repeatOf = ({ number, title }: Pick<Issue, "number" | "title">) => ({
  name: shortened(title),
  instruction: [
    `Create a new issue like #${number} “${title}”.`,
    `Read #${number} first, and give the new one the same title, description, priority, labels, project, deal, customer and assignee. Leave out its comments, its status and its due day.`,
    `If #${number} is gone, create the issue with only this title and say so. Otherwise say nothing.`,
  ].join(" "),
});
