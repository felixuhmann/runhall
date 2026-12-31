import { issueKey, progressOf, withNames } from "@company/shared";
import type { IssueSide } from "@company/shared";
import type { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { PART_LENGTH, partOf } from "../../../platform/text-part.ts";
import { reads } from "../../tools/tool.ts";
import { issueCalled } from "../by-name.service.ts";
import { readIssueTool } from "../issues.schemas.ts";
import { placeFacts } from "../issues.service.ts";
import { forModel } from "../issues.text.ts";
import { customerIn } from "../place.rules.ts";

type Comments = Awaited<ReturnType<WorkspaceRecords["comments"]["list"]>>;

const COMMENTS = 30;
/** The newest of the first `until` comments that fit into one part, and how to get those before them. */
function commentsIn({ comments, nameOf }: Comments, until?: number) {
  const written = comments
    .flatMap(({ body, ...comment }) => (body === null ? [] : [{ ...comment, body }]))
    .slice(0, until);
  const shown = [];
  let left = PART_LENGTH;
  for (const comment of written.slice(-COMMENTS).toReversed()) {
    const text = withNames(comment.body, nameOf);
    if (shown.length > 0 && text.length > left) {
      break;
    }
    left -= text.length;
    shown.unshift({
      id: comment.id,
      by: comment.by.name,
      at: comment.at,
      text,
      ...(comment.parentId && { replyTo: comment.parentId }),
    });
  }
  const older = written.length - shown.length;
  return {
    comments: shown,
    ...(older > 0 && {
      moreComments: `Older comments that are not here: ${older}. Read them with olderComments: ${older}.`,
    }),
  };
}

export const readIssue = reads({
  setting: {
    title: "Read issues",
    about: "Opens an issue with its description and its comments.",
  },
  description:
    "Returns an issue as it is now: its title, status, priority, assignee, the agent that works on it, due day, labels, project, milestone, deal, customer, parent, sub-issues with how many of them are done, relations to other issues, where side says what this issue is to the other one, such as blocks or duplicated_by, who created it, its description as text and its comments, the oldest first. Name it by its key, such as FOR-12. A long description comes in parts, and at first only the newest comments come, at most 30.",
  input: readIssueTool.input,
  run: ({ inRecords }, { issue: name, from, olderComments }) =>
    inRecords(async ({ records }): Promise<z.output<typeof readIssueTool.output> | string> => {
      const row = await issueCalled(records, name);
      if (typeof row === "string") {
        return row;
      }
      const prefix = await records.workspaces.prefix();
      const relations = (await records.relations.list(row.number)).map(({ side, issue }) => ({
        side,
        key: issueKey(prefix, issue.number),
        title: issue.title,
        status: issue.status,
      }));
      const othersAt = (wanted: IssueSide) =>
        relations.flatMap(({ side, ...issue }) => (side === wanted ? [issue] : []));
      const subIssues = othersAt("child");
      const projects = await records.projects.choices();
      const facts = await placeFacts(records, projects, [row]);
      return {
        ...forModel({
          issue: row,
          agent: row.agent?.name ?? null,
          labels: await records.labels.all(),
          projects,
          deal: [...facts.places.deals.values()][0] ?? null,
          customer: customerIn(row, facts),
        }),
        parent: othersAt("parent")[0] ?? null,
        subIssues: { ...progressOf(subIssues), issues: subIssues },
        relations: relations.filter(({ side }) => side !== "parent" && side !== "child"),
        createdBy: await records.issues.createdBy(row.id),
        lastEdit: { by: row.savedBy, at: row.savedAt.toISOString() },
        ...partOf(row.body, from),
        ...commentsIn(await records.comments.list(row.id), olderComments),
      };
    }),
});
