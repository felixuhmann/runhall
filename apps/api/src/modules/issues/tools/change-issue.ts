import { randomUUID } from "node:crypto";
import {
  NOBODY,
  NO_CUSTOMER,
  NO_DEAL,
  NO_LABEL,
  NO_MILESTONE,
  NO_PARENT,
  NO_PROJECT,
  createCommentInput,
  byId,
  clashOf,
  customerOf,
  givenCustomerOf,
  day,
  describeClash,
  inOrder,
  issueKey,
  issuePriority,
  issueStatus,
  pageTextInput,
  priorityName,
  progressOf,
  readIssueKey,
  relationSide,
  SEARCH_LIMIT,
  searchInput,
  sideName,
  statusName,
  todayIn,
  uuid,
  withNames,
} from "@company/shared";
import type {
  Assignment,
  CustomerName,
  IssuePriority,
  IssueSide,
  IssueStatus,
  IssueSummary,
  Label,
  Placement,
  Places,
  ProjectChoice,
  RelationSide,
} from "@company/shared";
import { z } from "zod";
import type { Signer } from "../../../database/actors.ts";
import { enterAs } from "../../../database/gate.ts";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { PART_LENGTH, partOf } from "../../../platform/text-part.ts";
import { problemsIn } from "../../pages/agent-pages.service.ts";
import { PASSAGE_LENGTH } from "../../pages/tools/search-pages.ts";
import { memberCalled, textNaming } from "../../runs/tools/ask-person.ts";
import { wantedBy } from "../../search/passages.service.ts";
import { prepared, reads, writes } from "../../tools/tool.ts";
import type { Approvable, Call, Outcome, RunContext } from "../../tools/tool.ts";
import type { WorkEvent } from "../activity.rules.ts";
import { addComment } from "../comments.service.ts";
import {
  ended,
  filterCalled,
  labelsCalled,
  listOf,
  noCustomerCalled,
  noProjectCalled,
  projectCalled,
} from "../filter-by-name.rules.ts";
import { findIssuesTool, readIssueTool } from "../issues.schemas.ts";
import type { ChangedIssue } from "../issues.schemas.ts";
import {
  allIssues,
  clashNow,
  closesLoop,
  customerNow,
  openIssue,
  originalOf,
  placementOf,
  placesAmong,
  plannedChange,
  savePlannedChange,
  searchIssues,
} from "../issues.service.ts";
import type { IssueRow } from "../issues.service.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });

const refused = (why: string) => `${why} Nothing was saved.`;
const saved = (text: string, issue: ChangedIssue["issue"]): Outcome => ({
  output: { text, issue },
  isDone: true,
});

const namesOf = (labels: Array<Label>, ids: Array<string>) =>
  labels.flatMap(({ id, name }) => (ids.includes(id) ? [name] : []));
const forModel = ({
  issue: { key, number, title, status, priority, assignee, dueOn, labelIds, assignment },
  agent,
  labels,
  projects,
  deal,
  customer,
}: {
  issue: IssueSummary & { key: string };
  /** What the one that works on it is called. */
  agent: string | null;
  /** All of the workspace. */
  labels: Array<Label>;
  projects: Array<ProjectChoice>;
  deal: CustomerName | null;
  customer: CustomerName | null;
}) => ({
  key,
  number,
  title,
  status,
  priority,
  assignee: assignee?.name ?? null,
  agent,
  due: dueOn,
  labels: namesOf(labels, labelIds),
  project: null,
  milestone: null,
  ...placementOf(projects, assignment),
  deal: deal && { id: deal.id, name: deal.name },
  customer,
});

const titled = ({ key, title }: { key: string; title: string }) => `${key} ${title}`;

/** The number in a key. Only an issue can be meant here, so a number is enough. */
export const issueNumberIn = (key: string, prefix: string) =>
  readIssueKey(/^\d+$/u.test(key.trim()) ? `#${key.trim()}` : key, prefix);

/** The issue with this key, or why there is none. */
async function issueCalled({ issues }: WorkspaceRecords, name: string, lock = false) {
  const prefix = await issues.prefix();
  const number = issueNumberIn(name, prefix);
  if (number === null) {
    return `“${name}” is not a key. Name the issue like ${issueKey(prefix, 12)}, or look with find_issues.`;
  }
  if (lock) {
    await issues.lock(number);
  }
  const row = await issues.find({ number });
  return row && !row.trashedAt
    ? { ...row, key: issueKey(prefix, number) }
    : `There is no issue ${issueKey(prefix, number)}. It may be in Trash.`;
}

/** The project and the milestone that a call names by their IDs, or why one is not there. */
function assignmentCalled(
  projects: Array<ProjectChoice>,
  { project: given, milestone }: Pick<z.output<typeof changeInput>, "project" | "milestone">,
  now: Assignment,
): Assignment | string {
  const id = given === undefined ? now?.projectId : given;
  if (id === undefined || id === null) {
    return milestone ? "Only an issue in a project can have a milestone." : null;
  }
  const project = projectCalled(projects, id);
  if (!project) {
    return noProjectCalled(id);
  }
  if (milestone === undefined || milestone === null) {
    const isKept = milestone === undefined && project.id === now?.projectId;
    return { projectId: project.id, milestoneId: isKept ? now.milestoneId : null };
  }
  const found = projectCalled(project.milestones, milestone);
  return found
    ? { projectId: project.id, milestoneId: found.id }
    : `“${project.name}” has no milestone with the ID “${milestone}”. Read the project again.`;
}
const placeIds = (place: Placement) =>
  place ? [place.project.id, ...(place.milestone ? [place.milestone.id] : [])] : [];

/** The customer that a call names by its ID, or why it cannot be that of an issue in this place. */
async function customerCalled(
  { companies }: WorkspaceRecords,
  named: string | null | undefined,
  place: Pick<IssueSummary, "assignment" | "dealId">,
  places: Places,
): Promise<{ companyId?: string | null } | string> {
  if (named === undefined) {
    return {};
  }
  const { data: id } = uuid.safeParse(named?.trim());
  const company = id && (await companies.find(id));
  if (named !== null && (!company || company.trashedAt)) {
    return noCustomerCalled(named, "company");
  }
  const companyId = company ? company.id : null;
  const given = givenCustomerOf(place, places);
  if (given === null || given.companyId === companyId) {
    return { companyId };
  }
  const { by, name } = given;
  const customer = (await companies.find(given.companyId))?.name ?? "another company";
  return `The ${by} “${name}” belongs to ${customer}, and so do all its issues. Change its customer with change_${by}, or take the issue out of the ${by}.`;
}

/** The deal that a call names by its ID, or why it is not there. */
async function dealCalled({ deals }: WorkspaceRecords, named: string | null | undefined) {
  if (named === null || named === undefined) {
    return null;
  }
  const { data: id } = uuid.safeParse(named.trim());
  return (id && (await deals.choice(id))) || noCustomerCalled(named, "deal");
}

const isDay = (due: string | null) => day.nullable().safeParse(due).success;
const NO_DAY = "due must be a day such as 2027-01-05.";

const person = z.string().nullable().optional();
const labelNames = z.array(z.string()).optional();
const parentKey = z.string().nullable().optional();
const placeId = z.string().nullable().optional();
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
const changeInput = z.object({
  issue: z.string(),
  title: z.string().optional(),
  edits: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
  status: issueStatus.optional(),
  priority: issuePriority.optional(),
  assignee: person,
  due: z.string().nullable().optional(),
  addLabels: labelNames,
  removeLabels: labelNames,
  parent: parentKey,
  project: placeId,
  milestone: placeId,
  deal: placeId,
  customer: placeId,
  relation: z.object({ side: relationSide, issue: z.string(), on: z.boolean() }).optional(),
});

interface Stands {
  status: IssueStatus;
  priority: IssuePriority;
  assigneeId: string | null;
  assignee: { name: string } | null;
  dueOn: string | null;
  labels: Array<string>;
  place: Placement;
  deal: { name: string } | null;
  customer: CustomerName | null;
}
/** What people and models read about each property, and which changes are about it. */
const properties: Array<{
  name: string;
  kinds: Array<WorkEvent["kind"]>;
  say: (issue: Stands) => string;
}> = [
  { name: "Status", kinds: ["status"], say: ({ status }) => statusName[status] },
  { name: "Priority", kinds: ["priority"], say: ({ priority }) => priorityName[priority] },
  {
    name: "Assignee",
    kinds: ["assignee", "assignee_left"],
    say: ({ assignee }) => assignee?.name ?? NOBODY,
  },
  { name: "Due", kinds: ["due"], say: ({ dueOn }) => dueOn ?? "No day" },
  { name: "Labels", kinds: ["label"], say: ({ labels }) => labels.join(", ") || NO_LABEL },
  {
    name: "Project",
    kinds: ["project"],
    say: ({ place }) =>
      place ? `${place.project.name}, ${place.milestone?.name ?? NO_MILESTONE}` : NO_PROJECT,
  },
  { name: "Deal", kinds: ["deal"], say: ({ deal }) => deal?.name ?? NO_DEAL },
  { name: "Customer", kinds: ["customer"], say: ({ customer }) => customer?.name ?? NO_CUSTOMER },
];

/** What a card says about the issues that a change adds or takes away, and their IDs. */
async function relationsIn({ issues }: WorkspaceRecords, events: Array<WorkEvent>) {
  const prefix = await issues.prefix();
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
      const { issues } = call.records;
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
      const key = issueKey(await issues.prefix(), number);
      return saved(`Created ${key} “${text.title}”.`, { number, key, title: text.title });
    },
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
      return saved(ended(`Changed ${key}: ${what.join(", ")}`), { number, key, title: text.title });
    },
  };
}

type Comments = Awaited<ReturnType<WorkspaceRecords["comments"]["list"]>>;

const COMMENTS = 30;
/** The newest of the first `until` comments that fit into one part, and how to get those before them. */
function commentsIn({ comments, nameOf }: Comments, until?: number) {
  const written = comments
    .flatMap(({ body, ...comment }) => (body === null ? [] : [{ ...comment, body }]))
    .slice(0, until);
  const shown = [];
  let left = PART_LENGTH;
  for (const comment of written.slice(-COMMENTS).toReversed()) {
    const text = withNames(comment.body, nameOf);
    if (shown.length > 0 && text.length > left) {
      break;
    }
    left -= text.length;
    shown.unshift({
      id: comment.id,
      by: comment.by.name,
      at: comment.at,
      text,
      ...(comment.parentId && { replyTo: comment.parentId }),
    });
  }
  const older = written.length - shown.length;
  return {
    comments: shown,
    ...(older > 0 && {
      moreComments: `Older comments that are not here: ${older}. Read them with olderComments: ${older}.`,
    }),
  };
}

const commentInput = z.object({
  issue: z.string(),
  text: z.string(),
  replyTo: z.string().optional(),
});

async function planComment(
  call: Call,
  { issue: name, text, replyTo }: z.output<typeof commentInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await issueCalled(records, name, true);
  if (typeof row === "string") {
    return refused(row);
  }
  const written = await textNaming(call, text);
  if (typeof written === "string") {
    return refused(written);
  }
  const { ids, names, nameOf: memberName } = written;
  const { data: body, error } = createCommentInput.shape.body.safeParse(written.body);
  if (error) {
    return refused(problemsIn(error));
  }
  const { comments, nameOf } = await records.comments.list(row.id);
  const answered = comments.find(({ id }) => id === replyTo);
  // Replies are one level deep, so an answer to one stands below the same comment.
  const first = comments.find(({ id }) => id === (answered?.parentId ?? replyTo));
  if (replyTo !== undefined && !(answered?.body && first?.body)) {
    return refused("The comment in replyTo is not there. Read the issue again.");
  }
  const { number, key, title } = row;
  return {
    title: `Comment on ${key} “${title}”`,
    content: {
      kind: "fields",
      fields: [
        ...(answered?.body
          ? [{ name: `Answers ${answered.by.name}`, value: withNames(answered.body, nameOf) }]
          : []),
        { name: "Comment", value: withNames(body, memberName) },
      ],
    },
    plan: { ids },
    run: async () => {
      await addComment(records, signerOf(call), row.id, {
        id: randomUUID(),
        parentId: first?.id ?? null,
        body,
      });
      const told = names.length > 0 ? ` and mentioned ${listOf(names)}` : "";
      return saved(ended(`Commented on ${key}${told}`), { number, key, title });
    },
  };
}

/** The same filter and order as in the lists of people. It comes before the limit. */
async function findIssues(
  { runtime, reader, job: { workspaceId } }: RunContext,
  { words = "", order, ...named }: z.output<typeof findIssuesTool.input>,
): Promise<z.output<typeof findIssuesTool.output> | string> {
  // A model may ask with a whole paragraph.
  const query = words.trim().slice(0, 200);
  const { error } = query ? searchInput.safeParse({ query }) : {};
  if (error) {
    return problemsIn(error);
  }
  const wanted = query ? await wantedBy(runtime, query) : null;
  return enterAs(runtime.database, workspaceId, reader, async (entry) => {
    const { issuePrefix, timeZone } = entry.workspace;
    const { agents, issues, labels, projects, deals, members } = entry.records;
    const all = await allIssues(entry.records);
    const known = { labels: await labels.all(), projects: await projects.choices() };
    const inside = { projects: byId(known.projects), deals: byId(await deals.choices()) };
    const companies = await entry.records.companies.live();
    const working = await issues.agents();
    const me = "userId" in reader ? reader.userId : reader.privateTo;
    // Someone who left still stands on closed issues.
    const people = new Map([
      ...all.flatMap(({ assignee }) => (assignee ? [[assignee.userId, assignee] as const] : [])),
      ...(await members()).map(
        ({ userId, user }) => [userId, { userId, name: user.name }] as const,
      ),
    ]);
    const filter = filterCalled(named, {
      people: [...people.values()],
      // Those on issues that this reader cannot use come too.
      agents: [...working, ...(await agents.usable())],
      ...known,
      deals: inside.deals,
      companies,
      me,
    });
    if (typeof filter === "string") {
      return filter;
    }
    const fitting = inOrder(
      all,
      { filters: [filter], order: order ?? "newest" },
      { me, today: todayIn(timeZone, new Date()), ...inside },
    );
    const describe = (issue: IssueSummary) => {
      const customerId = customerOf(issue, inside);
      const { project, milestone, deal, customer, ...rest } = forModel({
        issue: { ...issue, key: issueKey(issuePrefix, issue.number) },
        agent: working.find(({ id }) => id === issue.agentId)?.name ?? null,
        ...known,
        deal: (issue.dealId !== null && inside.deals.get(issue.dealId)) || null,
        customer: companies.find(({ id }) => id === customerId) ?? null,
      });
      return {
        ...rest,
        project: project?.name ?? null,
        milestone: milestone?.name ?? null,
        deal: deal?.name ?? null,
        customer: customer?.name ?? null,
      };
    };
    if (!wanted) {
      return { total: fitting.length, issues: fitting.slice(0, SEARCH_LIMIT).map(describe) };
    }
    const { total, issues: found } = await searchIssues(entry, query, wanted, PASSAGE_LENGTH, {
      ids: fitting.map(({ id }) => id),
      isOrdered: order !== undefined,
    });
    return {
      total,
      issues: found.map((match) => ({
        ...describe(match),
        found: match.snippet.map(({ text }) => text).join(""),
      })),
    };
  });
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
    run: ({ runtime, reader, job: { workspaceId } }, { issue: name, from, olderComments }) =>
      enterAs(
        runtime.database,
        workspaceId,
        reader,
        async ({ records }): Promise<z.output<typeof readIssueTool.output> | string> => {
          const row = await issueCalled(records, name);
          if (typeof row === "string") {
            return row;
          }
          const prefix = await records.issues.prefix();
          const relations = (await records.issues.relations(row.number)).map(({ side, issue }) => ({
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
        },
      ),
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
