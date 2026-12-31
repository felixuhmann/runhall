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
import type { IssueActivity, IssueSide } from "@company/shared";
import { z } from "zod";
import { change } from "../../platform/stored-json.ts";
import type { Signed, TextLine, CommentLine } from "./comments.rules.ts";
import { ofText, ofComments } from "./comments.rules.ts";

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
