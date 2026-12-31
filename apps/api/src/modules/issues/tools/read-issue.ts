import { withNames } from "@company/shared";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { PART_LENGTH } from "../../../platform/text-part.ts";

type Comments = Awaited<ReturnType<WorkspaceRecords["comments"]["list"]>>;

const COMMENTS = 30;
/** The newest of the first `until` comments that fit into one part, and how to get those before them. */
export function commentsIn({ comments, nameOf }: Comments, until?: number) {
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
