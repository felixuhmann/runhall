import type { Issue } from "@company/shared";

/** What a routine is told that adds this issue again and again. It reads the issue as it is then. */
export const repeatOf = (key: string, { title }: Pick<Issue, "title">) => ({
  name: title,
  instruction: [
    `Create a new issue like ${key} “${title}”.`,
    `Read ${key} first, and give the new one the same title, description, priority, labels, project, deal, customer and assignee. Leave out its comments, its status and its due day.`,
    `If ${key} is gone, create the issue with only this title and say so. Otherwise say nothing.`,
  ].join(" "),
});
