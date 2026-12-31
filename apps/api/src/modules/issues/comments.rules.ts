import type { IssueActivity, IssueComment } from "@company/shared";

export type Signed = Pick<IssueActivity, "by" | "at" | "thread">;
/** One version, and how it differs from the one before. The first has none. */
export type TextLine = Signed & {
  number: number;
  title: string;
  before: string | null;
  isNewText: boolean;
};

export function ofText({
  by,
  at,
  thread,
  number,
  title,
  before,
  isNewText,
}: TextLine): Array<IssueActivity> {
  const signed = { by, at, thread };
  if (number === 1) {
    return [{ kind: "created", ...signed }];
  }
  return [
    ...(before !== null && before !== title
      ? [{ kind: "title" as const, ...signed, from: before, to: title }]
      : []),
    ...(isNewText ? [{ kind: "text" as const, ...signed }] : []),
  ];
}

export type CommentLine = IssueComment & { parentId: string | null };

/** Deleted ones are left out, except above replies that are still there. */
export function ofComments(
  comments: Array<CommentLine>,
): Array<Extract<IssueActivity, { kind: "comment" }>> {
  const repliesTo = Map.groupBy(
    comments.filter(({ parentId, body }) => parentId !== null && body !== null),
    ({ parentId }) => parentId,
  );
  return comments.flatMap(({ parentId, ...comment }) => {
    const replies = repliesTo.get(comment.id) ?? [];
    return parentId === null && (comment.body !== null || replies.length > 0)
      ? {
          kind: "comment" as const,
          ...comment,
          replies: replies.map(({ parentId: _, ...reply }) => reply),
        }
      : [];
  });
}
