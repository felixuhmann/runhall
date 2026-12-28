import { randomUUID } from "node:crypto";
import {
  NO_LEAD,
  changeProjectInput,
  createProjectInput,
  projectStatus,
  projectStatusName,
  SEARCH_LIMIT,
  uuid,
} from "@company/shared";
import type { ChangeProjectInput } from "@company/shared";
import { z } from "zod";
import { NOT_FOUND } from "../../domain/lookup.ts";
import { noProjectCalled } from "../../domain/names.ts";
import { countProject } from "../../domain/project.ts";
import type { ProjectEvent, ProjectValues } from "../../domain/project.ts";
import { findProjectsTool, readProjectTool } from "../../domain/project-tools.ts";
import type { ChangedProject } from "../../domain/project-tools.ts";
import type { Signer } from "../../repositories/actor-records.ts";
import type { WorkspaceRecords } from "../../repositories/workspace-records.ts";
import { problemsIn } from "../agent-pages.ts";
import { enterAs } from "../gate.ts";
import { wantedBy } from "../passages.ts";
import { isProblem } from "../problem.ts";
import { createWithHome, planProjectChange, saveProjectChange } from "../projects.ts";
import type { ProjectPlan, ProjectRow } from "../projects.ts";
import { memberCalled } from "./people.ts";
import { prepared, reads, writes } from "./tool.ts";
import type { Approvable, Call, Outcome } from "./tool.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
const refused = (why: string) => `${why} Nothing was saved.`;
const saved = <Output extends ChangedProject>(output: Output): Outcome => ({
  output,
  isDone: true,
});

function forModel(row: ProjectRow) {
  const { progress, milestones } = countProject(row);
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    status: row.status,
    lead: row.lead?.name ?? null,
    start: row.startOn,
    target: row.targetOn,
    issues: progress,
    milestones,
  };
}
const linkTo = ({ id, title }: { id: string; title: string }) => ({ title, page: `<page:${id}>` });

/** The project with this ID, or why there is none. */
async function projectWith({ projects }: WorkspaceRecords, given: string) {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await projects.find(id));
  return row && !row.trashedAt ? row : noProjectCalled(given);
}

type Stands = Omit<ProjectValues, "name" | "leadId"> & {
  name: string;
  lead: { name: string } | null;
};
/** What people and models read about each property, and which changes are about it. */
const properties: Array<{
  name: string;
  kinds: Array<ProjectEvent["kind"]>;
  say: (project: Stands) => string;
}> = [
  { name: "Name", kinds: ["name"], say: ({ name }) => name },
  { name: "Summary", kinds: ["summary"], say: ({ summary }) => summary ?? "No summary" },
  { name: "Status", kinds: ["status"], say: ({ status }) => projectStatusName[status] },
  { name: "Lead", kinds: ["lead", "lead_left"], say: ({ lead }) => lead?.name ?? NO_LEAD },
  { name: "Start", kinds: ["start"], say: ({ startOn }) => startOn ?? "No day" },
  { name: "Target", kinds: ["target"], say: ({ targetOn }) => targetOn ?? "No day" },
];

const createInput = z.object({
  name: z.string(),
  summary: z.string().nullable().optional(),
  lead: z.string().nullable().optional(),
  status: projectStatus.optional(),
  start: z.string().nullable().optional(),
  target: z.string().nullable().optional(),
});

async function planNew(
  call: Call,
  {
    lead: called = null,
    summary = null,
    status = "backlog",
    start = null,
    target = null,
    name,
  }: z.output<typeof createInput>,
): Promise<Approvable | string> {
  const lead = called === null ? null : await memberCalled(call, called);
  if (typeof lead === "string") {
    return refused(lead);
  }
  const { data, error } = createProjectInput.safeParse({
    id: randomUUID(),
    name,
    summary,
    leadId: lead?.userId ?? null,
    status,
    startOn: start,
    targetOn: target,
  });
  if (error) {
    return refused(problemsIn(error));
  }
  return {
    title: `Create the project “${data.name}”`,
    content: {
      kind: "fields",
      fields: [
        ...properties.flatMap((it) =>
          it.name === "Name" ? [] : [{ name: it.name, value: it.say({ ...data, lead }) }],
        ),
        { name: "Home page", value: "A new page that everyone can read" },
      ],
    },
    plan: { ids: lead ? [lead.userId] : [] },
    run: async () => {
      const { id, home } = await createWithHome(call.records, signerOf(call), data);
      return saved({
        text: `Created the project “${data.name}”.`,
        project: { id, name: data.name },
        home: home && linkTo(home).page,
      });
    },
  };
}

const text = z.string().nullable();
const changeInput = z.object({
  projectId: z.string(),
  change: z.discriminatedUnion("property", [
    z.object({ property: z.enum(["name", "summary", "lead", "start", "target"]), to: text }),
    z.object({ property: z.literal("status"), to: projectStatus }),
    z.object({
      property: z.literal("milestone"),
      id: z.string().optional(),
      to: z.object({ name: z.string().optional(), due: z.string().optional() }).nullable(),
    }),
    z.object({ property: z.literal("page"), pageId: z.string() }),
    z.object({ property: z.literal("web"), url: z.string(), title: z.string() }),
    z.object({ property: z.literal("unlink"), id: z.string() }),
  ]),
});
type Given = z.output<typeof changeInput>["change"];

/** The change with the values of now as what the agent saw. It holds the workspace alone. */
function asChange(row: ProjectRow, given: Given, leadId: string | null) {
  switch (given.property) {
    case "lead":
      return { property: "lead", from: row.leadId, to: leadId };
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
      return given;
  }
}

const sayMilestone = ({ name, dueOn }: { name: string; dueOn: string }) => `${name}, ${dueOn}`;
/**
 * What a card says about a milestone or a link, and the IDs that it is about. Not everyone who sees
 * the card can open a page that it names, so its title stays out.
 */
async function partIn(
  { projects }: WorkspaceRecords,
  { row, part }: ProjectPlan,
): Promise<{ fields: Array<{ name: string; value: string }>; ids: Array<string> }> {
  if (part === null) {
    return { fields: [], ids: [] };
  }
  if (part.property === "milestone") {
    const { id, from, to } = part;
    const losing = row.issues.filter(({ milestoneId }) => to === null && milestoneId === id).length;
    return {
      fields: [
        {
          name: to ? "Milestone" : "No longer a milestone",
          value: [from, to].flatMap((it) => (it ? [sayMilestone(it)] : [])).join(" → "),
        },
        ...(losing > 0 ? [{ name: "Issues that lose it", value: String(losing) }] : []),
      ],
      ids: from ? [id] : [],
    };
  }
  if (part.property === "link") {
    const { to } = part;
    return to.kind === "page"
      ? { fields: [{ name: "Page", value: `<page:${to.pageId}>` }], ids: [to.pageId] }
      : { fields: [{ name: "Link", value: `${to.title}, ${to.url}` }], ids: [] };
  }
  const { links } = await projects.links(row.id);
  return {
    fields: links
      .filter(({ id }) => id === part.id)
      .map((link) => ({
        name: "No longer linked",
        value: link.kind === "page" ? `<page:${link.pageId}>` : `${link.title}, ${link.url}`,
      })),
    ids: [part.id],
  };
}

/** Why a link cannot be there. Nothing else is refused, because the values of now are what it saw. */
const whyNot = (input: ChangeProjectInput) =>
  input.property === "link" && input.to.kind === "web"
    ? "The project links to this address already, with another title. Take that link away first."
    : NOT_FOUND;

async function planChange(
  call: Call,
  { projectId, change }: z.output<typeof changeInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await projectWith(records, projectId);
  if (typeof row === "string") {
    return refused(row);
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
  const { data: input, error } = changeProjectInput.safeParse(
    asChange(row, change, lead?.userId ?? null),
  );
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
  if (!plan.isChange) {
    return `“${row.name}” is already so. Nothing was changed.`;
  }
  const { values, events } = plan;
  const next = { ...row, ...values, lead: "leadId" in values ? lead : row.lead };
  const part = await partIn(records, plan);
  const fields = [
    ...properties.flatMap(({ name, kinds, say }) =>
      events.some(({ kind }) => kinds.includes(kind))
        ? [{ name, value: `${say(row)} → ${say(next)}` }]
        : [],
    ),
    ...part.fields,
  ];
  return {
    title: `Change the project “${row.name}”`,
    content: { kind: "fields", fields },
    plan: {
      ids: [
        row.id,
        ...("leadId" in values ? [row.leadId, values.leadId].flatMap((id) => id ?? []) : []),
        ...part.ids,
      ],
    },
    run: async () => {
      await saveProjectChange(records, signerOf(call), plan);
      const what = fields.map(({ name, value }) => `${name.toLowerCase()} ${value}`).join(", ");
      return saved({
        text: `Changed the project “${row.name}”: ${what}.`,
        project: { id: row.id, name: next.name },
      });
    },
  };
}

/** Everyone in a workspace can see and change its projects, and so can every agent. */
export const projectTools = {
  find_projects: reads({
    setting: { title: "Find projects", about: "Finds projects by their names and summaries." },
    description:
      "Finds projects, the best match of words first, or all by name without words. At most 20 of total come. issues says how many are done, without canceled ones and duplicates. To find the issues of a project, give its id to find_issues.",
    input: findProjectsTool.input,
    run: async (
      { runtime, reader, job: { workspaceId } },
      { words },
    ): Promise<z.output<typeof findProjectsTool.output>> => {
      const wanted = words === undefined ? null : await wantedBy(runtime, words);
      return enterAs(runtime.database, workspaceId, reader, async ({ records: { projects } }) => {
        const all = new Map((await projects.live()).map((row) => [row.id, row]));
        const found = wanted
          ? (await projects.search(wanted, SEARCH_LIMIT)).flatMap(({ id }) => all.get(id) ?? [])
          : [...all.values()];
        return { total: found.length, projects: found.slice(0, SEARCH_LIMIT).map(forModel) };
      });
    },
  }),
  read_project: reads({
    setting: { title: "Read projects", about: "Opens a project with its milestones and links." },
    description:
      "Returns a project as it is now, with its milestones by day, its links and its home. home is a page: open it with read_page and write it with edit_page. Pages that you cannot open are left out.",
    input: readProjectTool.input,
    run: ({ runtime, reader, job: { workspaceId } }, { projectId }) =>
      enterAs(
        runtime.database,
        workspaceId,
        reader,
        async ({ records }): Promise<z.output<typeof readProjectTool.output> | string> => {
          const row = await projectWith(records, projectId);
          if (typeof row === "string") {
            return row;
          }
          const { home, links } = await records.projects.links(row.id);
          return {
            ...forModel(row),
            milestones: countProject(row).milestoneDetails.map(({ id, name, dueOn, progress }) => ({
              id,
              name,
              due: dueOn,
              issues: progress,
            })),
            home: home && linkTo(home),
            links: links.map((link) =>
              link.kind === "page"
                ? { id: link.id, ...linkTo({ id: link.pageId, title: link.title }) }
                : { id: link.id, title: link.title, url: link.url },
            ),
          };
        },
      ),
  }),
  create_project: writes({
    setting: { title: "Create projects", about: "Creates projects, each with a page as its home." },
    description:
      "Creates a project under your name, with a new page as its home. Everyone in the workspace and every agent can read both, also when you work in an Only me thread, so leave out what only the person you work for should know. Look with find_projects first. summary is one line. status is backlog unless you say otherwise. lead is the name of a member. start and target are days such as 2027-01-05.",
    input: createInput,
    // Nobody leaves the workspace while they become the lead.
    exclusive: () => true,
    ...prepared(planNew),
  }),
  change_project: writes({
    setting: { title: "Change projects", about: "Changes a project, its milestones and links." },
    description:
      "Changes one thing about a project for everyone, under your name. Read the project first. null clears a summary, lead, start or target. milestone without id adds one and needs a name and a due day. With id it changes what you give, and to: null removes it from its issues too. page links to a page and web to an address. unlink takes the id of a link. Everyone sees the change, also when you work in an Only me thread.",
    input: changeInput,
    exclusive: () => true,
    ...prepared(planChange),
  }),
};
