import { randomUUID } from "node:crypto";
import {
  clashOf,
  givenCustomerOf,
  describeClash,
  issueKey,
  issuePriority,
  issueStatus,
  pageTextInput,
  sideName,
} from "@company/shared";
import { z } from "zod";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { issueCalled, assignmentCalled, dealCalled, customerCalled } from "../by-name.service.ts";
import { openIssue } from "../create.service.ts";
import { labelsCalled } from "../filter-by-name.rules.ts";
import { placeIds, placementOf } from "../issues.rules.ts";
import { person, labelNames, parentKey, placeId, isDay, NO_DAY } from "../issues.schemas.ts";
import { clashNow, customerNow, placesAmong } from "../issues.service.ts";
import { titled, properties } from "../issues.text.ts";

const createInput = z.object({
  title: z.string(),
  description: z.string().optional(),
  status: issueStatus.optional(),
  priority: issuePriority.optional(),
  assignee: person,
  due: z.string().nullable().optional(),
  labels: labelNames,
  parent: parentKey,
  project: placeId,
  milestone: placeId,
  deal: placeId,
  customer: placeId,
});

async function planNew(
  call: Call,
  {
    title,
    description = "",
    status = "todo",
    priority,
    assignee = null,
    due = null,
    labels: labelled = [],
    parent: above = null,
    ...given
  }: z.output<typeof createInput>,
): Promise<Approvable | string> {
  const { data: text, error } = pageTextInput.safeParse({ title, body: description });
  if (error) {
    return refused(problemsIn(error));
  }
  if (!isDay(due)) {
    return refused(NO_DAY);
  }
  const member = assignee === null ? null : await memberCalled(call, assignee);
  if (typeof member === "string") {
    return refused(member);
  }
  const labels = labelsCalled(await call.records.labels.all(), labelled);
  if (typeof labels === "string") {
    return refused(labels);
  }
  const parent = above === null ? null : await issueCalled(call.records, above, true);
  if (typeof parent === "string") {
    return refused(parent);
  }
  const projects = await call.records.projects.choices();
  const project = given.project === undefined ? parent?.assignment?.projectId : given.project;
  const assignment = assignmentCalled(projects, { ...given, project }, null);
  if (typeof assignment === "string") {
    return refused(assignment);
  }
  const place = placementOf(projects, assignment);
  const named = await dealCalled(call.records, given.deal);
  if (typeof named === "string") {
    return refused(named);
  }
  const places = await placesAmong(call.records, projects, [
    named?.id ?? null,
    parent?.dealId ?? null,
  ]);
  // Like the project, the deal and the customer of the parent hold only where the call names none. The
  // deal also has to fit what the call does name.
  const inherited =
    given.deal === undefined && parent?.dealId ? places.deals.get(parent.dealId) : undefined;
  const isFitting =
    inherited &&
    !clashOf({ assignment, dealId: inherited.id }, places) &&
    (given.customer === undefined || given.customer?.trim() === inherited.companyId);
  const deal = isFitting ? inherited : named;
  const at = { assignment, dealId: deal?.id ?? null };
  const clash = await clashNow(call.records, at, places);
  if (clash) {
    return refused(describeClash(clash));
  }
  const chosen = await customerCalled(call.records, given.customer, at, places);
  if (typeof chosen === "string") {
    return refused(chosen);
  }
  const own =
    chosen.companyId === undefined && parent
      ? (await customerNow(call.records, parent, places))?.id
      : chosen.companyId;
  const companyId = givenCustomerOf(at, places) === null ? (own ?? null) : null;
  const customer = await customerNow(call.records, { ...at, companyId }, places);
  const values = {
    status,
    priority: priority ?? parent?.priority ?? "none",
    assigneeId: member?.userId ?? null,
    dueOn: due,
  };
  return {
    title: `Create the issue “${text.title}”`,
    content: {
      kind: "fields",
      fields: [
        ...(text.body ? [{ name: "Description", value: text.body }] : []),
        ...(parent ? [{ name: sideName.parent, value: titled(parent) }] : []),
        ...properties.map(({ name, say }) => ({
          name,
          value: say({
            ...values,
            assignee: member,
            labels: labels.map((it) => it.name),
            place,
            deal,
            customer,
          }),
        })),
      ],
    },
    plan: {
      ids: [
        ...(member ? [member.userId] : []),
        ...labels.map(({ id }) => id),
        ...placeIds(place),
        ...(deal ? [deal.id] : []),
        ...(customer ? [customer.id] : []),
      ],
    },
    run: async () => {
      const { issues, workspaces } = call.records;
      await issues.lockCounter();
      const number = await openIssue(call.records, signerOf(call), {
        id: randomUUID(),
        ...text,
        ...values,
        parent: parent?.number ?? null,
        labelIds: labels.map((label) => label.id),
        ...at,
        companyId,
      });
      const key = issueKey(await workspaces.prefix(), number);
      return saved({
        text: `Created ${key} “${text.title}”.`,
        issue: { number, key, title: text.title },
      });
    },
  };
}

export const createIssue = writes({
  setting: { title: "Create issues", about: "Creates issues under its own name." },
  description:
    "Creates an issue under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. title says what is to be done. description is Markdown. status is todo unless you say otherwise. assignee is the name of a member, and the first name is enough. due is a day such as 2027-01-05. labels are names of labels that exist. create_label makes a new one. parent is the key of the issue that this one is a part of, such as FOR-12. project is an ID from find_projects and milestone one from read_project. deal is an ID from find_deals and makes the issue a follow-up, the next thing to do for that deal. Give it a due day and an assignee. customer is the ID of a company from find_customers. An issue has the customer of its project or else of its deal, so leave it out there. A project and a deal of two customers do not go together. Without a priority, a project, a deal or a customer it takes that of its parent.",
  input: createInput,
  ...prepared(planNew),
});
