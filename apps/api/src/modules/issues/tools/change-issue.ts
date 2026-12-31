import {
  NO_PARENT,
  describeClash,
  issueKey,
  pageTextInput,
  progressOf,
  sideName,
} from "@company/shared";
import type { IssueSide, RelationSide } from "@company/shared";
import type { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { partOf } from "../../../platform/text-part.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { reads, writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn, ended } from "../../tools/wording.text.ts";
import type { WorkEvent } from "../activity.schemas.ts";
import { issueCalled, assignmentCalled, dealCalled, customerCalled } from "../by-name.service.ts";
import { plannedChange, savePlannedChange } from "../change.service.ts";
import { labelsCalled } from "../filter-by-name.rules.ts";
import { placeIds, placementOf } from "../issues.rules.ts";
import { findIssuesTool, readIssueTool, isDay, NO_DAY, changeInput } from "../issues.schemas.ts";
import { customerNow, originalOf, placesAmong } from "../issues.service.ts";
import type { IssueRow } from "../issues.service.ts";
import { titled, namesOf, properties, forModel } from "../issues.text.ts";
import { closesLoop } from "../relations.service.ts";
import { commentInput, planComment } from "./comment-on-issue.ts";
import { createInput, planNew } from "./create-issue.ts";
import { findIssues } from "./find-issues.ts";
import { commentsIn } from "./read-issue.ts";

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

/** The other issue of a new parent or relation, or why it cannot be that. */
async function otherCalled(
  records: WorkspaceRecords,
  row: IssueRow & { key: string },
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
  const { title = row.title, edits = [], status, priority, assignee, due } = given;
  const { addLabels = [], removeLabels = [] } = given;
  const edited = applyEdits(row.body, edits);
  if ("refusal" in edited) {
    const why = explainRefusal(edited.refusal, "issue");
    return refused(edited.refusal.reason === "missing" ? `${why} Read the issue again.` : why);
  }
  const { data: text, error } = pageTextInput.safeParse({ title, body: edited.text });
  if (error) {
    return refused(problemsIn(error));
  }
  if (due !== undefined && !isDay(due)) {
    return refused(NO_DAY);
  }
  const member = typeof assignee === "string" ? await memberCalled(call, assignee) : null;
  if (typeof member === "string") {
    return refused(member);
  }
  const labels = await records.labels.all();
  const added = labelsCalled(labels, addLabels);
  const removed = labelsCalled(labels, removeLabels);
  if (typeof added === "string") {
    return refused(added);
  }
  if (typeof removed === "string") {
    return refused(removed);
  }
  // Those that this call does not name stay, also when someone else has just put them on.
  const kept = row.labelIds.filter((id) => !removed.some((label) => label.id === id));
  const labelIds = [...new Set([...kept, ...added.map(({ id }) => id)])];
  const { parent: above, relation } = given;
  const parent =
    typeof above === "string" ? await otherCalled(records, row, "parent", above) : null;
  if (typeof parent === "string") {
    return refused(parent);
  }
  const other =
    relation &&
    (relation.on
      ? await otherCalled(records, row, relation.side, relation.issue)
      : await issueCalled(records, relation.issue));
  if (typeof other === "string") {
    return refused(other);
  }
  const projects = await records.projects.choices();
  const assignment = assignmentCalled(projects, given, row.assignment);
  if (typeof assignment === "string") {
    return refused(assignment);
  }
  const deal = await dealCalled(records, given.deal);
  if (typeof deal === "string") {
    return refused(deal);
  }
  const dealId = given.deal === undefined ? row.dealId : (deal?.id ?? null);
  const places = await placesAmong(records, projects, [dealId]);
  const customer = await customerCalled(records, given.customer, { assignment, dealId }, places);
  if (typeof customer === "string") {
    return refused(customer);
  }
  const plan = await plannedChange(records, row, {
    ...text,
    ...customer,
    ...(status && { status }),
    ...(priority && { priority }),
    ...(assignee !== undefined && { assigneeId: member?.userId ?? null }),
    ...(due !== undefined && { dueOn: due }),
    labelIds,
    assignment,
    dealId,
    ...(above !== undefined && { parent: parent?.number ?? null }),
    ...(relation &&
      other && { relation: { side: relation.side, number: other.number, added: relation.on } }),
  }).catch((error_: unknown) => {
    if (isProblem(error_) && error_.clash) {
      return describeClash(error_.clash);
    }
    throw error_;
  });
  if (typeof plan === "string") {
    return refused(plan);
  }
  const { number, key } = row;
  if (!plan.isChange) {
    return `${key} is already so. Nothing was changed.`;
  }
  const related = await relationsIn(records, plan.events);
  const customers = plan.events.find((event) => event.kind === "customer")?.detail;
  const deals = plan.events.find((event) => event.kind === "deal")?.detail;
  const before = {
    ...row,
    deal: deals?.from ?? null,
    customer: customers?.from ?? null,
    labels: namesOf(labels, row.labelIds),
    place: placementOf(projects, row.assignment),
  };
  const next = {
    ...plan.values,
    assignee: member,
    labels: namesOf(labels, labelIds),
    place: placementOf(projects, assignment),
    deal: deals?.to ?? null,
    customer: customers?.to ?? null,
  };
  const fields = [
    ...(text.title === row.title ? [] : [{ name: "Title", value: `${row.title} → ${text.title}` }]),
    ...properties.flatMap(({ name: field, kinds, say }) =>
      plan.events.some(({ kind }) => kinds.includes(kind))
        ? [{ name: field, value: `${say(before)} → ${say(next)}` }]
        : [],
    ),
    ...related.fields,
  ];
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
        ...(member ? [member.userId] : []),
        ...[...added, ...removed].map(({ id }) => id),
        ...related.ids,
        ...plan.events.flatMap((event) =>
          event.kind === "project"
            ? [...placeIds(event.detail.from), ...placeIds(event.detail.to)]
            : [],
        ),
        ...[deals?.from, deals?.to, customers?.from, customers?.to].flatMap((it) =>
          it ? [it.id] : [],
        ),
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

/** Everyone in a workspace can see and change its issues, and so can every agent. */
export const issueTools = {
  find_issues: reads({
    setting: { title: "Find issues", about: "Finds issues by their words and by what they say." },
    description:
      'Finds issues, the work that this workspace tracks. total says how many there are, and at most 20 of them come. With words, the best match comes first, by the words and the meaning of titles, descriptions and comments, and found is the passage that fits best. A key such as FOR-12 finds that issue. Use "quotes" for words that must stand together. Without words, the newest come first. Everything else is a filter: an issue has to fit one value of each that you give. Without status, finished issues count too, and open ones are backlog, todo, in_progress and in_review. assignee has names, where a first name is enough, me for the one person you work for, or none. agent has names of the agents that work on it, or none. label has names of labels, or none. project has IDs from find_projects, or none. deal has IDs from find_deals, any for all follow-ups, which are the issues of open deals, or none. customer has IDs of companies from find_customers, or none, and an issue has the customer of its project or else of its deal. due is overdue, week for this week, or none. For a question such as what is urgent or who has nothing to do, give a filter and no words. order is newest, priority with the most urgent first, due with the next day first, or manual as people sorted them.',
    input: findIssuesTool.input,
    run: findIssues,
  }),
  read_issue: reads({
    setting: {
      title: "Read issues",
      about: "Opens an issue with its description and its comments.",
    },
    description:
      "Returns an issue as it is now: its title, status, priority, assignee, the agent that works on it, due day, labels, project, milestone, deal, customer, parent, sub-issues with how many of them are done, relations to other issues, where side says what this issue is to the other one, such as blocks or duplicated_by, who created it, its description as text and its comments, the oldest first. Name it by its key, such as FOR-12. A long description comes in parts, and at first only the newest comments come, at most 30.",
    input: readIssueTool.input,
    run: ({ inRecords }, { issue: name, from, olderComments }) =>
      inRecords(async ({ records }): Promise<z.output<typeof readIssueTool.output> | string> => {
        const row = await issueCalled(records, name);
        if (typeof row === "string") {
          return row;
        }
        const prefix = await records.workspaces.prefix();
        const relations = (await records.relations.list(row.number)).map(({ side, issue }) => ({
          side,
          key: issueKey(prefix, issue.number),
          title: issue.title,
          status: issue.status,
        }));
        const othersAt = (wanted: IssueSide) =>
          relations.flatMap(({ side, ...issue }) => (side === wanted ? [issue] : []));
        const subIssues = othersAt("child");
        const projects = await records.projects.choices();
        const places = await placesAmong(records, projects, [row.dealId]);
        return {
          ...forModel({
            issue: row,
            agent: row.agent?.name ?? null,
            labels: await records.labels.all(),
            projects,
            deal: [...places.deals.values()][0] ?? null,
            customer: await customerNow(records, row, places),
          }),
          parent: othersAt("parent")[0] ?? null,
          subIssues: { ...progressOf(subIssues), issues: subIssues },
          relations: relations.filter(({ side }) => side !== "parent" && side !== "child"),
          createdBy: await records.issues.createdBy(row.id),
          lastEdit: { by: row.savedBy, at: row.savedAt.toISOString() },
          ...partOf(row.body, from),
          ...commentsIn(await records.comments.list(row.id), olderComments),
        };
      }),
  }),
  create_issue: writes({
    setting: { title: "Create issues", about: "Creates issues under its own name." },
    description:
      "Creates an issue under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. title says what is to be done. description is Markdown. status is todo unless you say otherwise. assignee is the name of a member, and the first name is enough. due is a day such as 2027-01-05. labels are names of labels that exist. create_label makes a new one. parent is the key of the issue that this one is a part of, such as FOR-12. project is an ID from find_projects and milestone one from read_project. deal is an ID from find_deals and makes the issue a follow-up, the next thing to do for that deal. Give it a due day and an assignee. customer is the ID of a company from find_customers. An issue has the customer of its project or else of its deal, so leave it out there. A project and a deal of two customers do not go together. Without a priority, a project, a deal or a customer it takes that of its parent.",
    input: createInput,
    ...prepared(planNew),
  }),
  change_issue: writes({
    setting: { title: "Change issues", about: "Changes what an issue says and how it stands." },
    description:
      "Changes an issue for everyone, under your name. Read the issue before you change it, and give only what should change. issue is its key, such as FOR-12. edits change passages of the description: old is copied exactly from read_issue and must occur once, an empty old adds new as a line at the end, and an empty new removes old. assignee is the name of a member, and the first name is enough, and due is a day such as 2027-01-05. null clears either. addLabels and removeLabels are names of labels that exist, and all others stay. Only a person can give an issue to an agent. parent is the key of the issue that this one is a part of, and null takes it out. project and milestone are IDs from find_projects and read_project. null clears either, and another project clears the milestone. deal is an ID from find_deals, and null takes the issue off its deal. customer is the ID of a company from find_customers, and null clears it. An issue has the customer of its project or else of its deal, and only change_project and change_deal change that one. The one set on the issue stays, and counts again without them. A project and a deal of two customers do not go together. relation adds one with on: true and removes it with on: false. side says what this issue is to the other one. duplicate_of also sets the status duplicate, and another status removes it. Everything in one call is saved together or not at all. If a passage is gone, nothing is saved: read the issue again. Everyone in the workspace sees the change, also when you work in an Only me thread.",
    input: changeInput,
    // Two changes that look fine alone can lead issues back to themselves together.
    exclusive: ({ parent, relation }) => parent !== undefined || relation !== undefined,
    ...prepared(planChange),
  }),
  comment_on_issue: writes({
    setting: { title: "Comment on issues", about: "Writes comments under its own name." },
    description:
      "Writes a comment on an issue under your name. issue is its key, such as FOR-12. text is Markdown. @ before the name of a member, such as @Ana, puts the comment in that person's inbox. To answer a comment, give its id from read_issue as replyTo. Everyone in the workspace and every agent can read the comment, also when you work in an Only me thread, so leave out what only the person you work for should know.",
    input: commentInput,
    ...prepared(planComment),
  }),
};
