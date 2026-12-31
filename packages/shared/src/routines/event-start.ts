import { z } from "zod";
import { issueStatus, statusName } from "../issues/status.ts";
import { id } from "../primitives.ts";

/** What a filter names, as it is called now. The name is null once it is gone. */
const named = z.object({ id, name: z.string().nullable() });
type Named = z.infer<typeof named>;

const ofDeal = { label: named.optional(), owner: named.optional() };
const ofIssue = { label: named.optional(), project: named.optional(), assignee: named.optional() };
const on = z.literal("event");

/**
 * Starts a routine when something happens in Runhall. Everything in `only` has to fit, and nothing in it
 * means all. A stage, a status and the label of `issue_labeled` are what it got by that.
 */
export const eventStart = z.discriminatedUnion("event", [
  z.strictObject({
    on,
    event: z.enum(["deal_added", "deal_moved"]),
    only: z.strictObject({ stage: named.optional(), ...ofDeal }),
  }),
  z.strictObject({ on, event: z.enum(["deal_won", "deal_lost"]), only: z.strictObject(ofDeal) }),
  z.strictObject({
    on,
    event: z.enum(["issue_added", "issue_moved"]),
    only: z.strictObject({ status: issueStatus.optional(), ...ofIssue }),
  }),
  z.strictObject({ on, event: z.literal("issue_labeled"), only: z.strictObject(ofIssue) }),
  z.strictObject({
    on,
    event: z.literal("comment_added"),
    // Only an issue is in a project.
    only: z.union([
      z.strictObject({ about: z.enum(["issue", "deal", "company"]).optional() }),
      z.strictObject({ about: z.literal("issue").optional(), project: named }),
    ]),
  }),
  z.strictObject({
    on,
    event: z.literal("contact_added"),
    only: z.strictObject({ owner: named.optional() }),
  }),
]);
export type EventStart = z.infer<typeof eventStart>;

/** Whether it waits for something that is gone, so that it can never start anything. */
export const isGone = ({ only }: EventStart) =>
  Object.values<string | Named | undefined>(only).some(
    (it) => typeof it === "object" && it.name === null,
  );

const nameOf = ({ name }: Named) => name ?? "(deleted)";
const labeled = (label?: Named) => (label ? ` with the label ${nameOf(label)}` : "");
const dealOf = ({ owner, label }: { owner?: Named | undefined; label?: Named | undefined }) =>
  `a deal${owner ? ` of ${nameOf(owner)}` : ""}${labeled(label)}`;
const issueOf = ({
  project,
  assignee,
  label,
}: {
  project?: Named | undefined;
  assignee?: Named | undefined;
  label?: Named | undefined;
}) =>
  `an issue${project ? ` in the project ${nameOf(project)}` : ""}${assignee ? ` for ${nameOf(assignee)}` : ""}${labeled(label)}`;

/** Such as When a deal moves to Negotiation. */
export function eventInWords(start: EventStart): string {
  const { event, only } = start;
  switch (event) {
    case "deal_added":
      return `When ${dealOf(only)} is added${only.stage ? ` in ${nameOf(only.stage)}` : ""}`;
    case "deal_moved":
      return only.stage
        ? `When ${dealOf(only)} moves to ${nameOf(only.stage)}`
        : `When ${dealOf(only)} changes its stage`;
    case "deal_won":
      return `When ${dealOf(only)} is won`;
    case "deal_lost":
      return `When ${dealOf(only)} is lost`;
    case "issue_added":
      return `When ${issueOf(only)} is added${only.status ? ` as ${statusName[only.status]}` : ""}`;
    case "issue_moved":
      return only.status
        ? `When ${issueOf(only)} moves to ${statusName[only.status]}`
        : `When ${issueOf(only)} changes its status`;
    case "issue_labeled": {
      const { label, ...rest } = only;
      return `When ${issueOf(rest)} gets ${label ? `the label ${nameOf(label)}` : "a label"}`;
    }
    case "comment_added": {
      const { about } = only;
      return "project" in only
        ? `When someone comments on ${issueOf(only)}`
        : `When someone comments${about ? ` on ${about === "issue" ? "an issue" : `a ${about}`}` : ""}`;
    }
    case "contact_added":
      return `When a contact${only.owner ? ` of ${nameOf(only.owner)}` : ""} is added`;
  }
}
