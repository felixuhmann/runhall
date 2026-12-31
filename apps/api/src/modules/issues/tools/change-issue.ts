import { NO_PARENT, describeClash, issueKey, pageTextInput, sideName } from "@company/shared";
import type { RelationSide } from "@company/shared";
import type { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn, ended } from "../../tools/wording.text.ts";
import type { WorkEvent } from "../activity.schemas.ts";
import { dealCalled, issueCalled } from "../by-name.service.ts";
import { originalOf } from "../change.rules.ts";
import type { Wished } from "../change.rules.ts";
import { plannedChange, savePlannedChange } from "../change.service.ts";
import { labelsCalled } from "../filter-by-name.rules.ts";
import { isDay, NO_DAY, changeInput } from "../issues.schemas.ts";
import { placeFacts } from "../issues.service.ts";
import type { IssueRow } from "../issues.service.ts";
import { changedFields, namesOf, titled } from "../issues.text.ts";
import { assignmentCalled, customerCalled, idOfCustomer } from "../place-by-name.rules.ts";
import { placeIds } from "../place.rules.ts";
import type { Place, PlaceFacts } from "../place.rules.ts";
import { closesLoop } from "../relations.service.ts";

type Given = Omit<z.output<typeof changeInput>, "issue">;
type Row = IssueRow & { key: string };
type Plan = Awaited<ReturnType<typeof plannedChange>>;

/** What a card says about the issues that a change adds or takes away, and their IDs. */
async function relationsIn({ issues, workspaces }: WorkspaceRecords, events: Array<WorkEvent>) {
  const prefix = await workspaces.prefix();
  const changes = [];
  for (const { kind, detail } of events) {
    if (kind === "relation") {
      // Nothing comes back for one whose 30 days in Trash are over.
      const other = await issues.find({ number: detail.number });
      const name =
        other && !other.trashedAt
          ? titled({ key: issueKey(prefix, other.number), title: other.title })
          : "An issue in Trash";
      changes.push({ ...detail, name, ids: other ? [other.id] : [] });
    }
  }
  const parents = changes.filter(({ side }) => side === "parent");
  const parentAt = (isNew: boolean) =>
    parents.find(({ added }) => added === isNew)?.name ?? NO_PARENT;
  return {
    fields: [
      ...(parents.length > 0
        ? [{ name: sideName.parent, value: `${parentAt(false)} → ${parentAt(true)}` }]
        : []),
      ...changes.flatMap(({ side, added, name }) =>
        side === "parent"
          ? []
          : [
              {
                name: added ? sideName[side] : `No longer ${sideName[side].toLowerCase()}`,
                value: name,
              },
            ],
      ),
    ],
    ids: changes.flatMap(({ ids }) => ids),
  };
}

/** The IDs of the projects, milestones, deals and customers that a change takes away or sets. */
function placesNamed(events: Array<WorkEvent>) {
  return events.flatMap((event) => {
    if (event.kind === "project") {
      return [...placeIds(event.detail.from), ...placeIds(event.detail.to)];
    }
    return event.kind === "deal" || event.kind === "customer"
      ? [event.detail.from, event.detail.to].flatMap((it) => (it ? [it.id] : []))
      : [];
  });
}

/** The other issue of a new parent or relation, or why it cannot be that. */
async function otherCalled(
  records: WorkspaceRecords,
  row: Row,
  side: "parent" | RelationSide,
  name: string,
) {
  const other = await issueCalled(records, name);
  if (typeof other === "string") {
    return other;
  }
  if (other.number === row.number) {
    return `${row.key} is this issue itself. Name another one.`;
  }
  if (await closesLoop(records, row.number, side, other.number)) {
    return `This would close a loop between ${row.key} and ${other.key}.`;
  }
  const original = originalOf(row);
  return side === "duplicate_of" && original !== null && original !== other.number
    ? `${row.key} is a duplicate of another issue already. Give it another status first.`
    : other;
}

/** The text after the edits, or why they do not fit. */
function textAfter(row: Row, { title = row.title, edits = [] }: Given) {
  const edited = applyEdits(row.body, edits);
  if ("refusal" in edited) {
    const why = explainRefusal(edited.refusal, "issue");
    return edited.refusal.reason === "missing" ? `${why} Read the issue again.` : why;
  }
  const { data, error } = pageTextInput.safeParse({ title, body: edited.text });
  return error ? problemsIn(error) : data;
}

/** The labels after the change. Those that the call does not name stay, also when someone has just put them on. */
async function labelsAfter(
  records: WorkspaceRecords,
  row: Row,
  { addLabels = [], removeLabels = [] }: Given,
) {
  const all = await records.labels.all();
  const added = labelsCalled(all, addLabels);
  if (typeof added === "string") {
    return added;
  }
  const removed = labelsCalled(all, removeLabels);
  if (typeof removed === "string") {
    return removed;
  }
  const kept = row.labelIds.filter((id) => !removed.some((label) => label.id === id));
  const ids = [...new Set([...kept, ...added.map(({ id }) => id)])];
  return { all, ids, named: [...added, ...removed] };
}

/** The new parent and the other issue of a relation, or why one of them cannot be that. */
async function relationsCalled(
  records: WorkspaceRecords,
  row: Row,
  { parent: above, relation }: Given,
): Promise<Pick<Wished, "parent" | "relation"> | string> {
  const parent =
    typeof above === "string" ? await otherCalled(records, row, "parent", above) : null;
  if (typeof parent === "string") {
    return parent;
  }
  const wished = above === undefined ? {} : { parent: parent?.number ?? null };
  if (!relation) {
    return wished;
  }
  const { side, issue: name, on: added } = relation;
  const other = added
    ? await otherCalled(records, row, side, name)
    : await issueCalled(records, name);
  return typeof other === "string"
    ? other
    : { ...wished, relation: { side, number: other.number, added } };
}

/** The place that a call names, or why the issue cannot be there. What it leaves out stays. */
async function placeCalled(
  records: WorkspaceRecords,
  row: Row,
  given: Given,
): Promise<{ wished: Partial<Place>; facts: PlaceFacts | null } | string> {
  const { project, milestone, deal: dealGiven, customer: customerGiven } = given;
  if ([project, milestone, dealGiven, customerGiven].every((it) => it === undefined)) {
    return { wished: {}, facts: null };
  }
  const projects = await records.projects.choices();
  const assignment = assignmentCalled(projects, given, row.assignment);
  if (typeof assignment === "string") {
    return assignment;
  }
  const deal = await dealCalled(records, dealGiven);
  if (typeof deal === "string") {
    return deal;
  }
  const at = { assignment, dealId: dealGiven === undefined ? row.dealId : (deal?.id ?? null) };
  const facts = await placeFacts(records, projects, [
    row,
    { ...at, companyId: idOfCustomer(customerGiven) },
  ]);
  const customer = customerCalled(customerGiven, at, facts);
  return typeof customer === "string" ? customer : { wished: { ...at, ...customer }, facts };
}

/** Everything that a call names, or why something of it cannot be. */
async function givenIn(call: Call, row: Row, given: Given) {
  const { records } = call;
  const { status, priority, assignee, due } = given;
  const text = textAfter(row, given);
  if (typeof text === "string") {
    return text;
  }
  if (due !== undefined && !isDay(due)) {
    return NO_DAY;
  }
  const member = typeof assignee === "string" ? await memberCalled(call, assignee) : null;
  if (typeof member === "string") {
    return member;
  }
  const labels = await labelsAfter(records, row, given);
  if (typeof labels === "string") {
    return labels;
  }
  const relations = await relationsCalled(records, row, given);
  if (typeof relations === "string") {
    return relations;
  }
  const place = await placeCalled(records, row, given);
  if (typeof place === "string") {
    return place;
  }
  const wished: Wished = {
    ...text,
    ...place.wished,
    ...relations,
    ...(status && { status }),
    ...(priority && { priority }),
    ...(assignee !== undefined && { assigneeId: member?.userId ?? null }),
    ...(due !== undefined && { dueOn: due }),
    labelIds: labels.ids,
  };
  return { text, member, labels, facts: place.facts, wished };
}
type Found = Exclude<Awaited<ReturnType<typeof givenIn>>, string>;

/** The properties before and after a change, for its card. */
function fieldsOf(row: Row, { text, member, labels }: Found, { events, values }: Plan) {
  const customer = events.find((event) => event.kind === "customer")?.detail;
  const deal = events.find((event) => event.kind === "deal")?.detail;
  const project = events.find((event) => event.kind === "project")?.detail;
  const before = {
    ...row,
    labels: namesOf(labels.all, row.labelIds),
    place: project?.from ?? null,
    deal: deal?.from ?? null,
    customer: customer?.from ?? null,
  };
  const after = {
    ...values,
    assignee: member,
    labels: namesOf(labels.all, labels.ids),
    place: project?.to ?? null,
    deal: deal?.to ?? null,
    customer: customer?.to ?? null,
  };
  return [
    ...(text.title === row.title ? [] : [{ name: "Title", value: `${row.title} → ${text.title}` }]),
    ...changedFields(events, before, after),
  ];
}

/** Checks everything before it changes anything. */
async function planChange(
  call: Call,
  { issue: name, ...given }: z.output<typeof changeInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await issueCalled(records, name, true);
  if (typeof row === "string") {
    return refused(row);
  }
  const found = await givenIn(call, row, given);
  if (typeof found === "string") {
    return refused(found);
  }
  const plan = await plannedChange(records, row, found.wished, found.facts).catch(
    (error: unknown) => {
      if (isProblem(error) && error.clash) {
        return describeClash(error.clash);
      }
      throw error;
    },
  );
  if (typeof plan === "string") {
    return refused(plan);
  }
  const { number, key } = row;
  if (!plan.isChange) {
    return `${key} is already so. Nothing was changed.`;
  }
  const { text, member, labels } = found;
  const { edits = [] } = given;
  const related = await relationsIn(records, plan.events);
  const before = plan.events.find((event) => event.kind === "assignee")?.detail.from;
  const fields = [...fieldsOf(row, found, plan), ...related.fields];
  const what = [
    ...fields.map((field) => `${field.name.toLowerCase()} ${field.value}`),
    ...(text.body === row.body ? [] : ["description"]),
  ];
  return {
    title: `Change ${key} “${row.title}”`,
    content:
      edits.length > 0
        ? { kind: "changes", fields, text: "Description", edits, skillIds: [] }
        : { kind: "fields", fields },
    plan: {
      ids: [
        ...(before ? [before] : []),
        ...(member ? [member.userId] : []),
        ...labels.named.map(({ id }) => id),
        ...related.ids,
        ...placesNamed(plan.events),
      ],
    },
    run: async () => {
      await savePlannedChange(records, signerOf(call), plan);
      return saved({
        text: ended(`Changed ${key}: ${what.join(", ")}`),
        issue: { number, key, title: text.title },
      });
    },
  };
}

export const changeIssue = writes({
  setting: { title: "Change issues", about: "Changes what an issue says and how it stands." },
  description:
    "Changes an issue for everyone, under your name. Read the issue before you change it, and give only what should change. issue is its key, such as FOR-12. edits change passages of the description: old is copied exactly from read_issue and must occur once, an empty old adds new as a line at the end, and an empty new removes old. assignee is the name of a member, and the first name is enough, and due is a day such as 2027-01-05. null clears either. addLabels and removeLabels are names of labels that exist, and all others stay. Only a person can give an issue to an agent. parent is the key of the issue that this one is a part of, and null takes it out. project and milestone are IDs from find_projects and read_project. null clears either, and another project clears the milestone. deal is an ID from find_deals, and null takes the issue off its deal. customer is the ID of a company from find_customers, and null clears it. An issue has the customer of its project or else of its deal, and only change_project and change_deal change that one. The one set on the issue stays, and counts again without them. A project and a deal of two customers do not go together. relation adds one with on: true and removes it with on: false. side says what this issue is to the other one. duplicate_of also sets the status duplicate, and another status removes it. Everything in one call is saved together or not at all. If a passage is gone, nothing is saved: read the issue again. Everyone in the workspace sees the change, also when you work in an Only me thread.",
  input: changeInput,
  // Two changes that look fine alone can lead issues back to themselves together.
  exclusive: ({ parent, relation }) => parent !== undefined || relation !== undefined,
  ...prepared(planChange),
});
