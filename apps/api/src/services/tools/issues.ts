import { randomUUID } from "node:crypto";
import {
  NOBODY,
  NO_LABEL,
  NO_MILESTONE,
  NO_PARENT,
  NO_PROJECT,
  createCommentInput,
  day,
  inOrder,
  issueKey,
  issuePriority,
  issueStatus,
  mentionedIn,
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
  withNames,
} from "@company/shared";
import type {
  Assignment,
  IssuePriority,
  IssueSide,
  IssueStatus,
  IssueSummary,
  Label,
  Placement,
  ProjectChoice,
  RelationSide,
} from "@company/shared";
import { z } from "zod";
import { applyEdits, explainRefusal } from "../../domain/edits.ts";
import type { WorkEvent } from "../../domain/issue.ts";
import { findIssuesTool, readIssueTool } from "../../domain/issue-tools.ts";
import type { ChangedIssue } from "../../domain/issue-tools.ts";
import {
  filterCalled,
  labelsCalled,
  listOf,
  noProjectCalled,
  namingIn,
  noneCalled,
  peopleCalled,
  projectCalled,
} from "../../domain/names.ts";
import { partOf } from "../../domain/part.ts";
import type { Signer } from "../../repositories/actor-records.ts";
import type { WorkspaceRecords } from "../../repositories/workspace-records.ts";
import { problemsIn } from "../agent-pages.ts";
import { addComment } from "../comments.ts";
import { enterAs } from "../gate.ts";
import {
  closesLoop,
  openIssue,
  originalOf,
  placementOf,
  plannedChange,
  savePlannedChange,
  searchIssues,
  toSummary,
} from "../issues.ts";
import type { IssueRow } from "../issues.ts";
import { wantedBy } from "../passages.ts";
import { PASSAGE_LENGTH } from "./pages.ts";
import { prepared, reads, writes } from "./tool.ts";
import type { Approvable, Call, Outcome, RunContext } from "./tool.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });

const refused = (why: string) => `${why} Nothing was saved.`;
const saved = (text: string, issue: ChangedIssue["issue"]): Outcome => ({
  output: { text, issue },
  isDone: true,
});

const namesOf = (labels: Array<Label>, ids: Array<string>) =>
  labels.flatMap(({ id, name }) => (ids.includes(id) ? [name] : []));
const forModel = (
  {
    key,
    number,
    title,
    status,
    priority,
    assignee,
    dueOn,
    labelIds,
    assignment,
  }: IssueSummary & { key: string },
  labels: Array<Label>,
  projects: Array<ProjectChoice>,
) => ({
  key,
  number,
  title,
  status,
  priority,
  assignee: assignee?.name ?? null,
  due: dueOn,
  labels: namesOf(labels, labelIds),
  project: null,
  milestone: null,
  ...placementOf(projects, assignment),
});

const titled = ({ key, title }: { key: string; title: string }) => `${key} ${title}`;

/** The issue with this key, or why there is none. */
async function issueCalled({ issues }: WorkspaceRecords, name: string, lock = false) {
  const prefix = await issues.prefix();
  const key = name.trim();
  // Only an issue can be meant here, so a number is enough.
  const number = readIssueKey(/^\d+$/u.test(key) ? `#${key}` : key, prefix);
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

const membersOf = async ({ records }: Call) =>
  (await records.members()).map(({ userId, user }) => ({ userId, name: user.name }));

/** The member who is meant by a name, or why nobody is. */
async function memberCalled(call: Call, name: string) {
  const members = await membersOf(call);
  const [member, another] = peopleCalled(members, name);
  if (!member) {
    return noneCalled(
      name,
      ["member", "members"],
      members.map((it) => it.name),
    );
  }
  return another
    ? `Several members are called “${name}”. Only a person can choose one, on the page of the issue.`
    : member;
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
];

/** What a card says about the issues that a change adds or takes away, and their IDs. */
async function linksIn(
  { issues }: WorkspaceRecords,
  row: IssueRow,
  events: Array<WorkEvent>,
  added: Array<{ number: number; key: string; title: string } | null | undefined>,
) {
  const changes = events.flatMap((event) => (event.kind === "relation" ? [event.detail] : []));
  if (changes.length === 0) {
    return { fields: [], ids: [] };
  }
  const prefix = await issues.prefix();
  const there = (await issues.relations(row.number)).map(({ issue }) => ({
    ...issue,
    key: issueKey(prefix, issue.number),
  }));
  const names = new Map(
    [...there, ...added].flatMap((it) => (it ? [[it.number, titled(it)] as const] : [])),
  );
  const nameOf = (number: number) => names.get(number) ?? "An issue in Trash";
  const ids: Array<string> = [];
  for (const { number } of changes) {
    const id = await issues.idOf(number);
    if (id) {
      ids.push(id);
    }
  }
  const parents = changes.filter(({ side }) => side === "parent");
  const parentAt = (isNew: boolean) => {
    const change = parents.find((it) => it.added === isNew);
    return change ? nameOf(change.number) : NO_PARENT;
  };
  return {
    fields: [
      ...(parents.length > 0
        ? [{ name: sideName.parent, value: `${parentAt(false)} → ${parentAt(true)}` }]
        : []),
      ...changes.flatMap(({ side, number, added: isNew }) =>
        side === "parent"
          ? []
          : [
              {
                name: isNew ? sideName[side] : `No longer ${sideName[side].toLowerCase()}`,
                value: nameOf(number),
              },
            ],
      ),
    ],
    ids,
  };
}

async function planNew(
  call: Call,
  {
    title,
    description = "",
    status = "todo",
    priority = "none",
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
  const values = { status, priority, assigneeId: member?.userId ?? null, dueOn: due };
  return {
    title: `Create the issue “${text.title}”`,
    content: {
      kind: "fields",
      fields: [
        ...(text.body ? [{ name: "Description", value: text.body }] : []),
        ...(parent ? [{ name: sideName.parent, value: titled(parent) }] : []),
        ...properties.map(({ name, say }) => ({
          name,
          value: say({ ...values, assignee: member, labels: labels.map((it) => it.name), place }),
        })),
      ],
    },
    plan: {
      ids: [
        ...(member ? [member.userId] : []),
        ...labels.map(({ id }) => id),
        ...(parent ? [parent.id] : []),
        ...placeIds(place),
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
        assignment,
      });
      const key = issueKey(await issues.prefix(), number);
      return saved(`Created ${key} “${text.title}”.`, { number, key, title: text.title });
    },
  };
}

/** The other issue of a new parent or relation, or why it cannot be that. */
async function linkCalled(
  records: WorkspaceRecords,
  row: IssueRow & { key: string },
  side: "parent" | RelationSide,
  name: string,
) {
  const other = await issueCalled(records, name);
  if (typeof other === "string") {
    return other;
  }
  if (await closesLoop(records, row.number, side, other.number)) {
    return `With this, ${row.key} would lead back to itself.`;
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
  const parent = typeof above === "string" ? await linkCalled(records, row, "parent", above) : null;
  if (typeof parent === "string") {
    return refused(parent);
  }
  const other =
    relation &&
    (relation.on
      ? await linkCalled(records, row, relation.side, relation.issue)
      : await issueCalled(records, relation.issue));
  if (typeof other === "string") {
    return refused(other);
  }
  const projects = await records.projects.choices();
  const assignment = assignmentCalled(projects, given, row.assignment);
  if (typeof assignment === "string") {
    return refused(assignment);
  }
  const plan = await plannedChange(records, row, {
    ...text,
    ...(status && { status }),
    ...(priority && { priority }),
    ...(assignee !== undefined && { assigneeId: member?.userId ?? null }),
    ...(due !== undefined && { dueOn: due }),
    labelIds,
    assignment,
    ...(above !== undefined && { parent: parent?.number ?? null }),
    ...(relation &&
      other && { relation: { side: relation.side, other: other.number, added: relation.on } }),
  });
  const { number, key } = row;
  if (!plan.isChange) {
    return `${key} is already so. Nothing was changed.`;
  }
  const links = await linksIn(records, row, plan.events, [parent, other]);
  const before = {
    ...row,
    labels: namesOf(labels, row.labelIds),
    place: placementOf(projects, row.assignment),
  };
  const next = {
    ...plan.values,
    assignee: member,
    labels: namesOf(labels, labelIds),
    place: placementOf(projects, assignment),
  };
  const fields = [
    ...(text.title === row.title ? [] : [{ name: "Title", value: `${row.title} → ${text.title}` }]),
    ...properties.flatMap(({ name: field, kinds, say }) =>
      plan.events.some(({ kind }) => kinds.includes(kind))
        ? [{ name: field, value: `${say(before)} → ${say(next)}` }]
        : [],
    ),
    ...links.fields,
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
        ...links.ids,
        ...plan.events.flatMap((event) =>
          event.kind === "project"
            ? [...placeIds(event.detail.from), ...placeIds(event.detail.to)]
            : [],
        ),
      ],
    },
    run: async () => {
      await savePlannedChange(records, signerOf(call), plan);
      return saved(`Changed ${key}: ${what.join(", ")}.`, { number, key, title: text.title });
    },
  };
}

type Comments = Awaited<ReturnType<WorkspaceRecords["comments"]["list"]>>;

const COMMENTS = 30;
/** The newest of the first `until` comments, and how to get those before them. */
function commentsIn({ comments, nameOf }: Comments, until?: number) {
  const written = comments
    .flatMap(({ body, ...comment }) => (body === null ? [] : [{ ...comment, body }]))
    .slice(0, until);
  const older = Math.max(0, written.length - COMMENTS);
  return {
    comments: written.slice(older).map((comment) => ({
      id: comment.id,
      by: comment.by.name,
      at: comment.at,
      text: withNames(comment.body, nameOf),
      ...(comment.parentId && { replyTo: comment.parentId }),
    })),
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
  const members = await membersOf(call);
  const { body: written, unclear } = namingIn(text, members);
  if (unclear.length > 0) {
    return refused(
      `Several members are called “${unclear[0]}”. Write the full name, or leave out the @.`,
    );
  }
  const { data: body, error } = createCommentInput.shape.body.safeParse(written);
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
  const people = mentionedIn(body);
  const memberName = (id: string) => members.find(({ userId }) => userId === id)?.name;
  const names = people.flatMap((id) => memberName(id) ?? []);
  // The ID of nobody.
  if (names.length < people.length) {
    return refused("Name people with @ and their name, not with an ID.");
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
    plan: { ids: people },
    run: async () => {
      await addComment(records, signerOf(call), row.id, {
        id: randomUUID(),
        parentId: first?.id ?? null,
        body,
      });
      const told = names.length > 0 ? ` and mentioned ${listOf(names)}` : "";
      return saved(`Commented on ${key}${told}.`, { number, key, title });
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
    const { issues, labels, projects, members } = entry.records;
    const all = (await issues.changed(null)).rows.map(toSummary);
    const known = { labels: await labels.all(), projects: await projects.choices() };
    const me = "userId" in reader ? reader.userId : reader.privateTo;
    // Someone who left still stands on closed issues.
    const people = new Map([
      ...all.flatMap(({ assignee }) => (assignee ? [[assignee.userId, assignee] as const] : [])),
      ...(await members()).map(
        ({ userId, user }) => [userId, { userId, name: user.name }] as const,
      ),
    ]);
    const filter = filterCalled(named, { people: [...people.values()], ...known, me });
    if (typeof filter === "string") {
      return filter;
    }
    const fitting = inOrder(
      all,
      { filters: [filter], order: order ?? "newest" },
      { me, today: todayIn(timeZone, new Date()) },
    );
    const describe = (issue: IssueSummary) =>
      forModel(
        { ...issue, key: issueKey(issuePrefix, issue.number) },
        known.labels,
        known.projects,
      );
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
      'Finds issues, the work that this workspace tracks. total says how many there are, and at most 20 of them come. With words, the best match comes first, by the words and the meaning of titles, descriptions and comments, and found is the passage that fits best. A key such as FOR-12 finds that issue. Use "quotes" for words that must stand together. Without words, the newest come first. Everything else is a filter: an issue has to fit one value of each that you give. Without status, finished issues count too, and open ones are backlog, todo, in_progress and in_review. assignee has names, where a first name is enough, me for the one person you work for, or none. label has names of labels, or none. due is overdue, week for this week, or none. For a question such as what is urgent or who has nothing to do, give a filter and no words. order is newest, priority with the most urgent first, due with the next day first, or manual as people sorted them.',
    input: findIssuesTool.input,
    run: findIssues,
  }),
  read_issue: reads({
    setting: {
      title: "Read issues",
      about: "Opens an issue with its description and its comments.",
    },
    description:
      "Returns an issue as it is now: its title, status, priority, assignee, due day, labels, parent, sub-issues with how many of them are done, relations to other issues, who created it, its description as text and its comments, the oldest first. The side of a relation says what this issue is to the other one: it blocks it, is blocked_by it, is related to it, is a duplicate_of it, or is duplicated_by it. Name it by its key, such as FOR-12. A long description comes in parts, and only the newest 30 comments come at first.",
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
          const linkedAs = (wanted: IssueSide) =>
            relations.flatMap(({ side, ...issue }) => (side === wanted ? [issue] : []));
          const subIssues = linkedAs("child");
          return {
            ...forModel(row, await records.labels.all(), await records.projects.choices()),
            parent: linkedAs("parent")[0] ?? null,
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
      "Creates an issue under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. title says what is to be done. description is Markdown. status is todo unless you say otherwise. assignee is the name of a member, and the first name is enough. due is a day such as 2027-01-05. labels are names of labels that exist. Only a person can create a label. parent is the key of the issue that this one is a part of, such as FOR-12.",
    input: createInput,
    ...prepared(planNew),
  }),
  change_issue: writes({
    setting: { title: "Change issues", about: "Changes what an issue says and how it stands." },
    description:
      "Changes an issue for everyone, under your name. Read the issue before you change it, and give only what should change. issue is its key, such as FOR-12. edits change passages of the description: old is copied exactly from read_issue and must occur once, an empty old adds new as a line at the end, and an empty new removes old. assignee is the name of a member, and the first name is enough, and due is a day such as 2027-01-05. null clears either. addLabels and removeLabels are names of labels that exist, and all others stay. parent is the key of the issue that this one is a part of, and null takes it out. relation adds one relation with on: true and takes it away with on: false. side says what this issue is to the other one: it blocks it, is blocked_by it, is related to it, or is a duplicate_of it, which also closes this one as duplicate. Another status takes that away again. Everything in one call is saved together or not at all. If a passage is gone, nothing is saved: read the issue again. Everyone in the workspace sees the change, also when you work in an Only me thread.",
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
