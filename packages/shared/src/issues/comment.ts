import { z } from "zod";
import { activityLine, mention } from "../names.ts";
import { instant, id, words } from "../primitives.ts";

export const comment = activityLine.extend({
  id,
  authorId: id,
  /** Markdown that names people as `<person:ID>` and agents as `<agent:ID>`. Null once deleted. */
  body: z.string().nullable(),
  /** Whom it names, also those who left or were deleted. */
  mentions: z.array(mention.extend({ name: z.string() })),
  editedAt: instant.nullable(),
});
export type IssueComment = z.infer<typeof comment>;

const commentText = words("Write a comment.");
/** The client picks the ID, so that repeating the request makes no second comment. */
export const createCommentInput = z.object({ id, parentId: id.nullable(), body: commentText });
export type CreateCommentInput = z.infer<typeof createCommentInput>;
export const editCommentInput = z.object({ body: commentText });
export type EditCommentInput = z.infer<typeof editCommentInput>;
