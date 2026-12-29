import {
  customerName,
  day,
  isOpen,
  issuePriority,
  issueSide,
  issueStatus,
  label,
  mentionedIn,
  placement,
  uuid,
} from "@company/shared";
import type { CreateViewInput, IssueActivity, IssueComment, IssueSide } from "@company/shared";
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

export type ViewValues = Omit<CreateViewInput, "id">;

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

export function relationAt(number: number, side: IssueSide, other: number): Relation {
  switch (side) {
    case "parent":
      return { source: number, kind: "parent", target: other };
    case "child":
      return relationAt(other, "parent", number);
    case "blocks":
      return { source: number, kind: "blocks", target: other };
    case "blocked_by":
      return relationAt(other, "blocks", number);
    case "related":
      return { source: Math.min(number, other), kind: "related", target: Math.max(number, other) };
    case "duplicate_of":
      return { source: number, kind: "duplicate", target: other };
    case "duplicated_by":
      return relationAt(other, "duplicate_of", number);
  }
}

/** What this issue is to the other one, or `parent` and `child` for what the other one is. */
export const sideAt = (number: number, { source, kind }: Relation): IssueSide =>
  SIDES[kind][source === number ? 0 : 1];

export const change = <Value extends z.ZodType>(value: Value) =>
  z.object({ from: value, to: value });
/** What is kept of a change. Titles and texts have versions, and the first one says who began. */
export const workEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("status"), detail: change(issueStatus) }),
  z.object({ kind: z.literal("priority"), detail: change(issuePriority) }),
  z.object({ kind: z.literal("assignee"), detail: change(uuid.nullable()) }),
  z.object({ kind: z.literal("agent"), detail: change(uuid.nullable()) }),
  z.object({ kind: z.literal("due"), detail: change(day.nullable()) }),
  /** The label as it was then, because it can get another name or go. */
  z.object({ kind: z.literal("label"), detail: z.object({ label, added: z.boolean() }) }),
  /** The project and the milestone as they were then. */
  z.object({ kind: z.literal("project"), detail: change(placement) }),
  /** The companies as they were called then. */
  z.object({ kind: z.literal("customer"), detail: change(customerName.nullable()) }),
  /** The deals as they were called then. */
  z.object({ kind: z.literal("deal"), detail: change(customerName.nullable()) }),
  z.object({ kind: z.literal("assignee_left"), detail: z.object({ userId: uuid }) }),
  z.object({
    kind: z.literal("relation"),
    detail: z.object({ side: issueSide, number: z.int(), added: z.boolean() }),
  }),
  z.object({ kind: z.enum(["trashed", "restored"]), detail: z.object({}) }),
]);
export type WorkEvent = z.infer<typeof workEvent>;
export type RelationChange = Extract<WorkEvent, { kind: "relation" }>["detail"];

export function actorsIn({ kind, detail }: WorkEvent): Array<string> {
  if (kind === "assignee" || kind === "agent") {
    return [detail.from, detail.to].filter((id) => id !== null);
  }
  return kind === "assignee_left" ? [detail.userId] : [];
}

type Signed = Pick<IssueActivity, "by" | "at" | "thread">;
/** One version, and how it differs from the one before. The first has none. */
export type TextLine = Signed & {
  number: number;
  title: string;
  before: string | null;
  isNewText: boolean;
};

function ofText({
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

function ofEvent(
  { by, at, thread, kind, detail }: Signed & WorkEvent,
  nameOf: (id: string) => string,
): IssueActivity {
  const signed = { by, at, thread };
  const person = (userId: string) => ({ userId, name: nameOf(userId) });
  const agent = (id: string | null) => (id === null ? null : { id, name: nameOf(id) });
  const anyone = (userId: string | null) => (userId === null ? null : person(userId));
  switch (kind) {
    case "assignee":
      return { kind, ...signed, from: anyone(detail.from), to: anyone(detail.to) };
    case "agent":
      return { kind, ...signed, from: agent(detail.from), to: agent(detail.to) };
    case "assignee_left":
      return { kind, ...signed, who: person(detail.userId) };
    case "status":
      return { kind, ...signed, ...detail };
    case "priority":
      return { kind, ...signed, ...detail };
    case "due":
      return { kind, ...signed, ...detail };
    case "label":
      return { kind, ...signed, ...detail };
    case "project":
      return { kind, ...signed, ...detail };
    case "customer":
      return { kind, ...signed, ...detail };
    case "deal":
      return { kind, ...signed, ...detail };
    case "relation":
      return { kind, ...signed, ...detail };
    default:
      return { kind, ...signed };
  }
}

/** Whom a comment names. Nobody once it is deleted. */
export const namedIn = ({ body }: { body: string | null }) => mentionedIn(body ?? "");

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

/** All come in their order. At the same moment the text comes first, and a comment last. */
export const toActivity = (
  texts: Array<TextLine>,
  events: Array<Signed & WorkEvent>,
  comments: Array<CommentLine>,
  nameOf: (id: string) => string,
): Array<IssueActivity> =>
  [
    ...texts.flatMap(ofText),
    ...events.map((event) => ofEvent(event, nameOf)),
    ...ofComments(comments),
  ].toSorted((one, other) => Date.parse(one.at) - Date.parse(other.at));
