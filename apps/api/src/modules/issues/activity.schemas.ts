import {
  customerName,
  day,
  issuePriority,
  issueSide,
  issueStatus,
  label,
  placement,
  uuid,
} from "@company/shared";
import { z } from "zod";
import { change } from "../../platform/stored-json.ts";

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
