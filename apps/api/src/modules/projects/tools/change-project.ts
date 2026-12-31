import { randomUUID } from "node:crypto";
import {
  NO_CUSTOMER,
  changeObjectiveInput,
  changeProjectInput,
  createProjectInput,
  healthName,
  leadName,
  noLead,
  postUpdateInput,
  projectKind,
  projectStatus,
  projectStatusName,
  SEARCH_LIMIT,
  uuid,
  workHealth,
} from "@company/shared";
import type {
  ChangeObjectiveInput,
  ChangeProjectInput,
  CustomerName,
  ProjectKind,
} from "@company/shared";
import { z } from "zod";
import type { Signer } from "../../../database/actors.ts";
import { enterAs } from "../../../database/gate.ts";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import {
  ended,
  filterOfCustomers,
  noCustomerCalled,
  noProjectCalled,
} from "../../issues/filter-by-name.rules.ts";
import { problemsIn } from "../../pages/agent-pages.service.ts";
import { memberCalled } from "../../runs/tools/ask-person.ts";
import { wantedBy } from "../../search/passages.service.ts";
import { LINKED_ALREADY, linkFields } from "../../tools/links.ts";
import { NOT_FOUND } from "../../tools/results.text.ts";
import { prepared, reads, writes } from "../../tools/tool.ts";
import type { Approvable, Call, Outcome } from "../../tools/tool.ts";
import { countProject, countProjects } from "../projects.rules.ts";
import type { ProjectEvent, ProjectRow, ProjectValues } from "../projects.rules.ts";
import {
  addUpdate,
  createWithHome,
  planProjectChange,
  recordsOf,
  saveProjectChange,
} from "../projects.service.ts";
import type { ProjectPlan } from "../projects.service.ts";
import { findProjectsTool, readProjectTool } from "../projects.text.ts";
import type { ChangedProject, FoundProject } from "../projects.text.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
const refused = (why: string) => `${why} Nothing was saved.`;
const saved = (output: ChangedProject): Outcome => ({
  output,
  isDone: true,
});

const valuesFor = (row: ProjectRow) => ({
  id: row.id,
  name: row.name,
  summary: row.summary,
  status: row.status,
  lead: row.lead?.name ?? null,
  start: row.startOn,
  target: row.targetOn,
  latest: row.latest && { ...row.latest, by: row.latest.by.name },
});
export function projectForModel(row: ProjectRow) {
  const { progress, milestones } = countProject(row);
  return {
    kind: "project" as const,
    ...valuesFor(row),
    customer: row.company,
    issues: progress,
    milestones,
  };
}
const objectiveForModel = (row: ProjectRow) => ({
  kind: "objective" as const,
  ...valuesFor(row),
  completed: countProjects(row.projects),
});

/** The project or the objective with this ID, or why there is none. */
async function projectWith(records: WorkspaceRecords, kind: ProjectKind, given: string) {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await recordsOf(records, kind).find(id));
  return row && !row.trashedAt ? row : noProjectCalled(given, kind);
}

/** The company that a call names by its ID, or why it is not there. */
async function customerCalled(
  { companies }: WorkspaceRecords,
  given: string | null,
): Promise<CustomerName | null | string> {
  if (given === null) {
    return null;
  }
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await companies.find(id));
  return row && !row.trashedAt
    ? { id: row.id, name: row.name }
    : noCustomerCalled(given, "company");
}
const NO_CUSTOMER_HERE = "Only a project has a customer. An objective has none.";

type Stands = Omit<ProjectValues, "name" | "leadId" | "companyId"> & {
  name: string;
  lead: { name: string } | null;
  company: CustomerName | null;
};
/** What people and models read about each property, and which changes are about it. */
const propertiesOf = (
  kind: ProjectKind,
): Array<{
  name: string;
  kinds: Array<ProjectEvent["kind"]>;
  say: (project: Stands) => string;
}> => [
  { name: "Name", kinds: ["name"], say: ({ name }) => name },
  { name: "Summary", kinds: ["summary"], say: ({ summary }) => summary ?? "No summary" },
  { name: "Status", kinds: ["status"], say: ({ status }) => projectStatusName[kind][status] },
  {
    name: leadName[kind],
    kinds: ["lead", "lead_left"],
    say: ({ lead }) => lead?.name ?? noLead[kind],
  },
  ...(kind === "project"
    ? [
        {
          name: "Customer",
          kinds: ["customer" as const],
          say: ({ company }: Stands) => company?.name ?? NO_CUSTOMER,
        },
      ]
    : []),
  { name: "Start", kinds: ["start"], say: ({ startOn }) => startOn ?? "No day" },
  { name: "Target", kinds: ["target"], say: ({ targetOn }) => targetOn ?? "No day" },
];

const createInput = z.object({
  kind: projectKind,
  name: z.string(),
  summary: z.string().nullable().optional(),
  lead: z.string().nullable().optional(),
  status: projectStatus.optional(),
  start: z.string().nullable().optional(),
  target: z.string().nullable().optional(),
  customer: z.string().nullable().optional(),
});

async function planNew(
  call: Call,
  {
    kind,
    lead: called = null,
    summary = null,
    status = kind === "project" ? "backlog" : "in_progress",
    start = null,
    target = null,
    customer = null,
    name,
  }: z.output<typeof createInput>,
): Promise<Approvable | string> {
  const lead = called === null ? null : await memberCalled(call, called);
  if (typeof lead === "string") {
    return refused(lead);
  }
  if (kind === "objective" && customer !== null) {
    return refused(NO_CUSTOMER_HERE);
  }
  const company = await customerCalled(call.records, customer);
  if (typeof company === "string") {
    return refused(company);
  }
  const { data, error } = createProjectInput.safeParse({
    id: randomUUID(),
    name,
    summary,
    leadId: lead?.userId ?? null,
    status,
    startOn: start,
    targetOn: target,
    companyId: company?.id ?? null,
  });
  if (error) {
    return refused(problemsIn(error));
  }
  return {
    title: `Create the ${kind} “${data.name}”`,
    content: {
      kind: "fields",
      fields: [
        ...propertiesOf(kind).flatMap((it) =>
          it.name === "Name" ? [] : [{ name: it.name, value: it.say({ ...data, lead, company }) }],
        ),
        { name: "Home page", value: "A new page that everyone can read" },
      ],
    },
    plan: { ids: [...(lead ? [lead.userId] : []), ...(company ? [company.id] : [])] },
    run: async () => {
      const { id, home } = await createWithHome(call.records, signerOf(call), kind, data);
      const project = { kind, id, name: data.name };
      const text = `Created the ${kind} “${data.name}”.`;
      return { output: { text, project, home }, isDone: true };
    },
  };
}

const text = z.string().nullable();
const changeInput = z.object({
  kind: projectKind,
  id: z.string(),
  change: z.discriminatedUnion("property", [
    z.object({
      property: z.enum(["name", "summary", "lead", "start", "target", "customer"]),
      to: text,
    }),
    z.object({ property: z.literal("status"), to: projectStatus }),
    z.object({
      property: z.literal("milestone"),
      id: z.string().optional(),
      to: z.object({ name: z.string().optional(), due: z.string().optional() }).nullable(),
    }),
    z.object({ property: z.literal("page"), pageId: z.string() }),
    z.object({ property: z.literal("web"), url: z.string(), title: z.string() }),
    z.object({ property: z.literal("unlink"), id: z.string() }),
    z.object({ property: z.literal("project"), projectId: z.string(), isServed: z.boolean() }),
  ]),
});
type Given = z.output<typeof changeInput>["change"];
const ofProjects = new Set<Given["property"]>(["milestone", "page", "web", "unlink", "customer"]);

/** The change with the values of now as what the agent saw. It holds the workspace alone. */
function asChange(row: ProjectRow, given: Given, leadId: string | null) {
  switch (given.property) {
    case "lead":
      return { property: "lead", from: row.leadId, to: leadId };
    case "customer":
      return { ...given, from: row.company?.id ?? null, to: given.to?.trim() ?? null };
    case "start":
      return { ...given, from: row.startOn };
    case "target":
      return { ...given, from: row.targetOn };
    case "name":
    case "summary":
    case "status":
      return { ...given, from: row[given.property] };
    case "milestone": {
      const { id = randomUUID(), to } = given;
      const now = row.milestones.find((milestone) => milestone.id === id);
      return {
        property: "milestone",
        id,
        from: now ? { name: now.name, dueOn: now.dueOn } : null,
        to: to && { name: to.name ?? now?.name ?? "", dueOn: to.due ?? now?.dueOn },
      };
    }
    case "page":
      return { property: "link", to: { kind: "page", pageId: given.pageId } };
    case "web":
      return { property: "link", to: { kind: "web", url: given.url, title: given.title } };
    case "unlink":
    case "project":
      return given;
  }
}

const sayMilestone = ({ name, dueOn }: { name: string; dueOn: string }) => `${name}, ${dueOn}`;
/** What a card says about a milestone, a link or a project of an objective. */
async function partIn(
  { projects }: WorkspaceRecords,
  { row, part }: ProjectPlan,
): Promise<Array<{ name: string; value: string }>> {
  if (part === null) {
    return [];
  }
  if (part.property === "milestone") {
    const { id, from, to } = part;
    const losing = row.issues.filter(({ milestoneId }) => to === null && milestoneId === id).length;
    return [
      {
        name: to ? "Milestone" : "No longer a milestone",
        value: [from, to].flatMap((it) => (it ? [sayMilestone(it)] : [])).join(" → "),
      },
      ...(losing > 0 ? [{ name: "Issues that lose it", value: String(losing) }] : []),
    ];
  }
  if (part.property === "project") {
    const project = await projects.find(part.projectId);
    return [
      {
        name: part.isServed ? "Adds the project" : "Removes the project",
        value: project?.name ?? "",
      },
    ];
  }
  return linkFields(part, (await projects.links(row.id)).links);
}

/** Why a link or a project cannot be there. Of everything else the agent saw what stands there now. */
const whyNot = (input: ChangeProjectInput | ChangeObjectiveInput) =>
  input.property === "project"
    ? noProjectCalled(input.projectId)
    : input.property === "customer"
      ? noCustomerCalled(input.to ?? "", "company")
      : input.property === "link" && input.to.kind === "web"
        ? LINKED_ALREADY
        : NOT_FOUND;

async function planChange(
  call: Call,
  { kind, id: given, change }: z.output<typeof changeInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await projectWith(records, kind, given);
  if (typeof row === "string") {
    return refused(row);
  }
  if (kind === "objective" && ofProjects.has(change.property)) {
    return refused(
      "Only a project has a customer, milestones and links. An objective has a home and projects.",
    );
  }
  if (kind === "project" && change.property === "project") {
    return refused("A project has no projects. Change the objective that it serves.");
  }
  const lead =
    change.property === "lead" && change.to !== null ? await memberCalled(call, change.to) : null;
  if (typeof lead === "string") {
    return refused(lead);
  }
  if (
    change.property === "milestone" &&
    change.id !== undefined &&
    !row.milestones.some(({ id }) => id === change.id)
  ) {
    return refused(
      `“${row.name}” has no milestone with the ID “${change.id}”. Read the project again.`,
    );
  }
  const { data: input, error } = (
    kind === "project" ? changeProjectInput : changeObjectiveInput
  ).safeParse(asChange(row, change, lead?.userId ?? null));
  if (error) {
    return refused(problemsIn(error));
  }
  const plan = await planProjectChange(records, row, input).catch((error_: unknown) => {
    if (isProblem(error_)) {
      return whyNot(input);
    }
    throw error_;
  });
  if (typeof plan === "string") {
    return refused(plan);
  }
  if (!plan) {
    return `“${row.name}” is already so. Nothing was changed.`;
  }
  const { values, events } = plan;
  const customer = events.find((event) => event.kind === "customer")?.detail;
  const before = { ...row, company: customer?.from ?? row.company };
  const next = {
    ...row,
    ...values,
    lead: "leadId" in values ? lead : row.lead,
    company: customer ? customer.to : row.company,
  };
  const fields = [
    ...propertiesOf(kind).flatMap(({ name, kinds, say }) =>
      events.some((event) => kinds.includes(event.kind))
        ? [{ name, value: `${say(before)} → ${say(next)}` }]
        : [],
    ),
    ...(await partIn(records, plan)),
  ];
  return {
    title: `Change the ${kind} “${row.name}”`,
    content: { kind: "fields", fields },
    // The call names everything else by its ID.
    plan: {
      ids: "leadId" in values ? [row.leadId, values.leadId].flatMap((id) => id ?? []) : [],
    },
    run: async () => {
      await saveProjectChange(recordsOf(records, kind), signerOf(call), plan);
      const what = fields.map(({ name, value }) => `${name.toLowerCase()} ${value}`).join(", ");
      return saved({
        text: ended(`Changed the ${kind} “${row.name}”: ${what}`),
        project: { kind, id: row.id, name: next.name },
      });
    },
  };
}

const updateInput = z.object({
  kind: projectKind,
  id: z.string(),
  health: workHealth,
  text: z.string(),
});

async function planUpdate(
  call: Call,
  { kind, id: given, health, text }: z.output<typeof updateInput>,
): Promise<Approvable | string> {
  const row = await projectWith(call.records, kind, given);
  if (typeof row === "string") {
    return refused(row);
  }
  const { data, error } = postUpdateInput.safeParse({ id: randomUUID(), health, body: text });
  if (error) {
    return refused(problemsIn(error));
  }
  const { id, name } = row;
  return {
    title: `Post an update on the ${kind} “${name}”`,
    content: {
      kind: "fields",
      fields: [
        { name: "Health", value: healthName[health] },
        { name: "Update", value: data.body },
        { name: "Readers", value: "Everyone in the workspace. Nobody can change or delete it." },
      ],
    },
    run: async () => {
      await addUpdate(call.records, signerOf(call), { kind, id }, data);
      return saved({
        text: `Posted an update on the ${kind} “${name}”: ${healthName[health]}.`,
        project: { kind, id, name },
      });
    },
  };
}

/** Everyone in a workspace can see and change its projects and objectives, and so can every agent. */
export const projectTools = {
  find_projects: reads({
    setting: {
      title: "Find projects and objectives",
      about: "Finds them by their names and summaries.",
    },
    description:
      "Finds projects, or objectives, which are goals that projects serve. The best match of words first, or all by name without words. At most 20 of total come. customer has IDs of companies from find_customers, or none, and is only for projects. issues and completed say how much is done, without what is canceled or a duplicate.",
    input: findProjectsTool.input,
    run: async (
      { runtime, reader, job: { workspaceId } },
      { kind, words, customer = [] },
    ): Promise<z.output<typeof findProjectsTool.output> | string> => {
      if (kind === "objective" && customer.length > 0) {
        return NO_CUSTOMER_HERE;
      }
      const wanted = words === undefined ? null : await wantedBy(runtime, words);
      const forModel: (row: ProjectRow) => FoundProject =
        kind === "project" ? projectForModel : objectiveForModel;
      return enterAs(runtime.database, workspaceId, reader, async ({ records }) => {
        const projects = recordsOf(records, kind);
        const wantedCustomers = filterOfCustomers(
          customer,
          customer.length > 0 ? await records.companies.live() : [],
        );
        if (typeof wantedCustomers === "string") {
          return wantedCustomers;
        }
        const all = (await projects.live()).filter(
          ({ company }) => customer.length === 0 || wantedCustomers.includes(company?.id ?? "none"),
        );
        if (!wanted) {
          return { total: all.length, projects: all.slice(0, SEARCH_LIMIT).map(forModel) };
        }
        const { total, found } = await projects.search(
          wanted,
          SEARCH_LIMIT,
          customer.length > 0 ? all.map(({ id }) => id) : null,
        );
        const rows = new Map(all.map((row) => [row.id, row]));
        return { total, projects: found.flatMap(({ id }) => rows.get(id) ?? []).map(forModel) };
      });
    },
  }),
  read_project: reads({
    setting: {
      title: "Read projects and objectives",
      about: "Opens one with its latest update and what belongs to it.",
    },
    description:
      "Returns a project with its customer, its milestones by day, its links, the objectives it serves and the deals behind it, or an objective with its projects. home is a page: open it with read_page and write it with edit_page. Pages that you cannot open are left out.",
    input: readProjectTool.input,
    run: ({ runtime, reader, job: { workspaceId } }, { kind, id: given }) =>
      enterAs(
        runtime.database,
        workspaceId,
        reader,
        async ({ records }): Promise<z.output<typeof readProjectTool.output> | string> => {
          const row = await projectWith(records, kind, given);
          if (typeof row === "string") {
            return row;
          }
          const projects = recordsOf(records, kind);
          const { home, links } = await projects.links(row.id);
          const [update] = await projects.updates(row.id, 1);
          const latest = update
            ? { health: update.health, by: update.by.name, at: update.at, text: update.body }
            : null;
          if (kind === "objective") {
            const served = await records.projects.withIds(row.projects.map(({ id }) => id));
            return {
              ...objectiveForModel(row),
              latest,
              home,
              projects: served.map(projectForModel),
            };
          }
          return {
            ...projectForModel(row),
            latest,
            milestones: countProject(row).milestoneDetails.map(
              ({ id, name, dueOn, progress, isDone }) => ({
                id,
                name,
                due: dueOn,
                issues: progress,
                isDone,
              }),
            ),
            objectives: row.objectives,
            deals: (await records.deals.ofProject(row.id)).map(({ once, monthly, ...deal }) => ({
              ...deal,
              once: once === null ? null : once / 100,
              monthly: monthly === null ? null : monthly / 100,
            })),
            home,
            links: links.map((link) =>
              link.kind === "page"
                ? { id: link.id, title: link.title, pageId: link.pageId }
                : { id: link.id, title: link.title, url: link.url },
            ),
          };
        },
      ),
  }),
  create_project: writes({
    setting: {
      title: "Create projects and objectives",
      about: "Creates them, each with a page as its home.",
    },
    description:
      "Creates a project or an objective under your name, with a new page as its home. Everyone in the workspace and every agent can read both, also when you work in an Only me thread, so leave out what only the person you work for should know. Look with find_projects first. summary is one line. lead is the name of a member. An objective calls it owner. customer is the ID of the company from find_customers that a project is for. start and target are days such as 2027-01-05.",
    input: createInput,
    // Nobody leaves the workspace while they become the lead.
    exclusive: () => true,
    ...prepared(planNew),
  }),
  change_project: writes({
    setting: {
      title: "Change projects and objectives",
      about: "Changes one, its milestones and links, or the projects of an objective.",
    },
    description:
      "Changes one thing about a project or an objective for everyone, under your name. Read it first. null clears a summary, lead, customer, start or target. customer is the ID of a company from find_customers. It is that of all issues in the project too. milestone without id adds one and needs a name and a due day. With id it changes what you give, and to: null removes it from its issues too. page links to a page and web to an address. unlink takes the id of a link. Only an objective has project, which adds a project that serves it, or removes it.",
    input: changeInput,
    exclusive: () => true,
    ...prepared(planChange),
  }),
  post_update: writes({
    setting: { title: "Post updates", about: "Says how a project or an objective stands." },
    description:
      "Posts how a project or an objective stands, under your name. Read it and its latest update first. Everyone in the workspace sees the update, also when you work in an Only me thread, and nobody can change or delete it: the next one corrects it.",
    input: updateInput,
    exclusive: () => true,
    ...prepared(planUpdate),
  }),
};
