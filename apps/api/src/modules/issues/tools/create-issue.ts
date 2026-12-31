import { randomUUID } from "node:crypto";
import { issueKey, issuePriority, issueStatus, pageTextInput, sideName } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { dealCalled, issueCalled } from "../by-name.service.ts";
import { openIssue } from "../create.service.ts";
import { labelsCalled } from "../filter-by-name.rules.ts";
import { person, labelNames, parentKey, placeId, isDay, NO_DAY } from "../issues.schemas.ts";
import { placeFacts } from "../issues.service.ts";
import type { IssueRow } from "../issues.service.ts";
import { titled, properties } from "../issues.text.ts";
import { assignmentCalled, idOfCustomer, placeOfNew } from "../place-by-name.rules.ts";
import { placeIds, placementOf } from "../place.rules.ts";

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

/** The place that a call names, together with that of the parent, or why it cannot be there. */
async function placeCalled(
  records: WorkspaceRecords,
  given: Pick<z.output<typeof createInput>, "project" | "milestone" | "deal" | "customer">,
  parent: IssueRow | null,
) {
  const projects = await records.projects.choices();
  const project = given.project === undefined ? parent?.assignment?.projectId : given.project;
  const assignment = assignmentCalled(projects, { ...given, project }, null);
  if (typeof assignment === "string") {
    return assignment;
  }
  const deal = await dealCalled(records, given.deal);
  if (typeof deal === "string") {
    return deal;
  }
  const named = { assignment, dealId: deal?.id ?? null, companyId: idOfCustomer(given.customer) };
  const facts = await placeFacts(records, projects, [named, ...(parent ? [parent] : [])]);
  const found = placeOfNew(
    { assignment, deal: given.deal === undefined ? undefined : deal, customer: given.customer },
    parent,
    facts,
  );
  return typeof found === "string" ? found : { ...found, names: placementOf(projects, assignment) };
}

/** Everything that a call names, or why something of it cannot be. */
async function givenIn(call: Call, given: z.output<typeof createInput>) {
  const { records } = call;
  const { title, description = "", assignee = null, due = null, parent: above = null } = given;
  const { data: text, error } = pageTextInput.safeParse({ title, body: description });
  if (error) {
    return problemsIn(error);
  }
  if (!isDay(due)) {
    return NO_DAY;
  }
  const member = assignee === null ? null : await memberCalled(call, assignee);
  if (typeof member === "string") {
    return member;
  }
  const labels = labelsCalled(await records.labels.all(), given.labels ?? []);
  if (typeof labels === "string") {
    return labels;
  }
  const parent = above === null ? null : await issueCalled(records, above, true);
  if (typeof parent === "string") {
    return parent;
  }
  const place = await placeCalled(records, given, parent);
  if (typeof place === "string") {
    return place;
  }
  const values = {
    status: given.status ?? "todo",
    priority: given.priority ?? parent?.priority ?? "none",
    assigneeId: member?.userId ?? null,
    dueOn: due,
  };
  return { text, member, labels, parent, values, ...place };
}

async function planNew(
  call: Call,
  given: z.output<typeof createInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const found = await givenIn(call, given);
  if (typeof found === "string") {
    return refused(found);
  }
  const { text, member, labels, parent, values, place, names, deal, customer } = found;
  const shown = {
    ...values,
    assignee: member,
    labels: labels.map(({ name }) => name),
    place: names,
    deal,
    customer,
  };
  return {
    title: `Create the issue “${text.title}”`,
    content: {
      kind: "fields",
      fields: [
        ...(text.body ? [{ name: "Description", value: text.body }] : []),
        ...(parent ? [{ name: sideName.parent, value: titled(parent) }] : []),
        ...properties.map(({ name, say }) => ({ name, value: say(shown) })),
      ],
    },
    plan: {
      ids: [
        ...(member ? [member.userId] : []),
        ...labels.map(({ id }) => id),
        ...placeIds(names),
        ...(deal ? [deal.id] : []),
        ...(customer ? [customer.id] : []),
      ],
    },
    run: async () => {
      await records.issues.lockCounter();
      const number = await openIssue(records, signerOf(call), {
        id: randomUUID(),
        ...text,
        ...values,
        ...place,
        parent: parent?.number ?? null,
        labelIds: labels.map(({ id }) => id),
      });
      const key = issueKey(await records.workspaces.prefix(), number);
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
