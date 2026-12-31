import type { IssueActivity } from "@company/shared";
import type { WorkEvent } from "./activity.schemas.ts";
import type { Signed, TextLine, CommentLine } from "./comments.rules.ts";
import { ofText, ofComments } from "./comments.rules.ts";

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
