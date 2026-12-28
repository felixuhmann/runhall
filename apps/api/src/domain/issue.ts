import {
  day,
  isOpen,
  issuePriority,
  issueSide,
  issueStatus,
  label,
  mentionedIn,
  uuid,
} from "@company/shared";
import type { IssueActivity, IssueComment, IssueSide, RelationSide } from "@company/shared";
import { z } from "zod";

/** What stands before the numbers of a new workspace: the first letters of its name. */
export function prefixFor(name: string): string {
  const letters = name
    .replaceAll(/[^A-Za-z]/gu, "")
    .slice(0, 3)
    .toUpperCase();
  return letters.length < 2 ? "ISS" : letters;
}

export const OPEN_STATUSES = issueStatus.options.filter(isOpen);

const SIDES = {
  parent: ["parent", "child"],
  blocks: ["blocks", "blocked_by"],
  related: ["related", "related"],
  duplicate: ["duplicate_of", "duplicated_by"],
} as const;
/** As it is stored, by the numbers of the issue that points and the one it points to. */
export interface Relation {
  source: number;
  kind: keyof typeof SIDES;
  target: number;
}

export function relationAt(number: number, side: RelationSide, other: number): Relation {
  switch (side) {
    case "blocks":
      return { source: number, kind: "blocks", target: other };
    case "blocked_by":
      return { source: other, kind: "blocks", target: number };
    case "related":
      return { source: Math.min(number, other), kind: "related", target: Math.max(number, other) };
    case "duplicate_of":
      return { source: number, kind: "duplicate", target: other };
  }
}

/** What the other issue of a relation is to this one. */
export const sideAt = (number: number, { source, kind }: Relation): IssueSide =>
  SIDES[kind][source === number ? 0 : 1];

const change = <Value extends z.ZodType>(value: Value) => z.object({ from: value, to: value });
/** What is kept of a change. Titles and texts have versions, and the first one says who began. */
export const workEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status"), detail: change(issueStatus) }),
  z.object({ kind: z.literal("priority"), detail: change(issuePriority) }),
  z.object({ kind: z.literal("assignee"), detail: change(uuid.nullable()) }),
  z.object({ kind: z.literal("due"), detail: change(day.nullable()) }),
  /** The label as it was then, because it can get another name or go. */
  z.object({ kind: z.literal("label"), detail: z.object({ label, added: z.boolean() }) }),
  z.object({ kind: z.literal("assignee_left"), detail: z.object({ userId: uuid }) }),
  z.object({
    kind: z.literal("relation"),
    detail: z.object({ side: issueSide, number: z.int(), added: z.boolean() }),
  }),
  z.object({ kind: z.enum(["trashed", "restored"]), detail: z.object({}) }),
]);
export type WorkEvent = z.infer<typeof workEvent>;

export function peopleIn({ kind, detail }: WorkEvent): Array<string> {
  if (kind === "assignee") {
    return [detail.from, detail.to].filter((id) => id !== null);
  }
  return kind === "assignee_left" ? [detail.userId] : [];
}

type Signed = Pick<IssueActivity, "by" | "at">;
/** One version, and how it differs from the one before. The first has none. */
export type TextLine = Signed & {
  number: number;
  title: string;
  before: string | null;
  isNewText: boolean;
};

function ofText({ by, at, number, title, before, isNewText }: TextLine): Array<IssueActivity> {
  if (number === 1) {
    return [{ kind: "created", by, at }];
  }
  return [
    ...(before !== null && before !== title
      ? [{ kind: "title" as const, by, at, from: before, to: title }]
      : []),
    ...(isNewText ? [{ kind: "text" as const, by, at }] : []),
  ];
}

function ofEvent(
  { by, at, kind, detail }: Signed & WorkEvent,
  nameOf: (userId: string) => string,
): IssueActivity {
  const person = (userId: string) => ({ userId, name: nameOf(userId) });
  const anyone = (userId: string | null) => (userId === null ? null : person(userId));
  switch (kind) {
    case "assignee":
      return { kind, by, at, from: anyone(detail.from), to: anyone(detail.to) };
    case "assignee_left":
      return { kind, by, at, who: person(detail.userId) };
    case "status":
      return { kind, by, at, ...detail };
    case "priority":
      return { kind, by, at, ...detail };
    case "due":
      return { kind, by, at, ...detail };
    case "label":
      return { kind, by, at, ...detail };
    case "relation":
      return { kind, by, at, ...detail };
    default:
      return { kind, by, at };
  }
}

/** Whom a comment names. Nobody once it is deleted. */
export const namedIn = ({ body }: { body: string | null }) => mentionedIn(body ?? "");

type CommentLine = IssueComment & { parentId: string | null };

/** Deleted ones are left out, except above replies that are still there. */
function ofComments(comments: Array<CommentLine>): Array<IssueActivity> {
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

/** All come in their order. At the same moment the text comes first, and a comment last. */
export const toActivity = (
  texts: Array<TextLine>,
  events: Array<Signed & WorkEvent>,
  comments: Array<CommentLine>,
  nameOf: (userId: string) => string,
): Array<IssueActivity> =>
  [
    ...texts.flatMap(ofText),
    ...events.map((event) => ofEvent(event, nameOf)),
    ...ofComments(comments),
  ].toSorted((one, other) => Date.parse(one.at) - Date.parse(other.at));
