import {
  NO_CUSTOMER,
  NO_UPDATE,
  healthName,
  projectName,
  projectStatusName,
  leadName,
  noLead,
} from "@company/shared";
import type {
  Change,
  Lookup,
  CustomerName,
  ProjectKind,
  ChangeObjectiveInput,
  ChangeProjectInput,
} from "@company/shared";
import type { z } from "zod";
import { noCustomerCalled } from "../customers/by-name.rules.ts";
import { idsInWords, LINKED_ALREADY, NOT_FOUND, lower } from "../tools/wording.text.ts";
import { countProject, countProjects } from "./projects.rules.ts";
import { findProjectsTool, readProjectTool, changedProject } from "./projects.schemas.ts";
import type {
  FoundProject,
  progress,
  aProject,
  anObjective,
  ProjectEvent,
  ProjectRow,
  ProjectValues,
} from "./projects.schemas.ts";

export function projectLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  if (toolName === "find_projects") {
    const { data: call } = findProjectsTool.input.safeParse(input);
    const { data: result } = findProjectsTool.output.safeParse(output);
    return call
      ? {
          kind: "projects",
          of: call.kind,
          query: call.words ?? null,
          filter: idsInWords(
            call.customer ?? [],
            (result?.projects ?? []).map((it) =>
              it.kind === "project" ? (it.customer?.name ?? null) : null,
            ),
            { one: "A customer", none: NO_CUSTOMER },
          ),
          found: result?.total ?? null,
        }
      : null;
  }
  const { data: call } = readProjectTool.input.safeParse(input);
  return toolName === "read_project" && call
    ? {
        kind: "project",
        of: call.kind,
        project: projectName.safeParse(output).data ?? null,
        isDone: output !== undefined,
      }
    : null;
}

const didToProject = {
  create_project: "created",
  change_project: "changed",
  post_update: "posted",
} as const;

export function projectChange(tool: string, output: unknown): Change | null {
  if (tool !== "create_project" && tool !== "change_project" && tool !== "post_update") {
    return null;
  }
  const saved = changedProject.safeParse(output).data;
  return {
    kind: "project",
    did: didToProject[tool],
    ...(saved ?? { text: String(output), project: null }),
  };
}

const done = ({ done: closed, of }: z.infer<typeof progress>, what = "issues") =>
  `${closed} of ${of} ${what}`;
const progressIn = (
  it:
    | Pick<z.infer<typeof aProject>, "kind" | "issues">
    | Pick<z.infer<typeof anObjective>, "kind" | "completed">,
) => (it.kind === "project" ? done(it.issues) : done(it.completed, "projects"));

type Words = Record<"escaped" | "oneLine", (text: string) => string>;

const inOneLine = (it: FoundProject, { escaped, oneLine }: Words) =>
  [
    `- **${escaped(oneLine(it.name))}**`,
    projectStatusName[it.kind][it.status],
    it.latest ? healthName[it.latest.health] : NO_UPDATE,
    progressIn(it),
  ].join(" · ");

/** What the tools found, as Markdown for the person who asked. */
export function projectsInWords(output: unknown, words: Words): string | null {
  const { data: found } = findProjectsTool.output.safeParse(output);
  if (found) {
    const { projects, total } = found;
    const more = total > projects.length ? `\n\nThe first ${projects.length} of ${total}.` : "";
    return projects.map((it) => inOneLine(it, words)).join("\n") + more || "It found none.";
  }
  const { data: project } = readProjectTool.output.safeParse(output);
  return project ? inFull(project, words) : null;
}

function inFull(project: z.infer<typeof readProjectTool.output>, words: Words) {
  const { escaped } = words;
  const { kind, summary, status, lead, start, target, latest: update, home } = project;
  const [parts, links] =
    project.kind === "objective"
      ? [project.projects.map((it) => inOneLine(it, words)), []]
      : [
          project.milestones.map(
            ({ name, due, issues, isDone }) =>
              `- **${escaped(name)}** · ${due} · ${done(issues)}${isDone ? " · Complete" : ""}`,
          ),
          [
            ...project.links.map((link) =>
              "url" in link ? `- [${escaped(link.title)}](${link.url})` : `- <page:${link.pageId}>`,
            ),
            ...project.deals.map(({ id }) => `- <deal:${id}>`),
            ...project.objectives.map(({ name }) => `- Serves **${escaped(name)}**`),
          ],
        ];
  return [
    ...(summary ? [summary] : []),
    [
      projectStatusName[kind][status],
      ...(lead ? [lead] : []),
      ...(project.kind === "project" && project.customer ? [project.customer.name] : []),
      ...(start ? [`from ${start}`] : []),
      ...(target ? [`until ${target}`] : []),
      progressIn(project),
    ].join(" · "),
    ...(update
      ? [`**${healthName[update.health]}** · ${escaped(update.by)}\n\n${update.text}`]
      : []),
    [...parts, ...(home ? [`- <page:${home.id}>`] : []), ...links].join("\n"),
  ].join("\n\n");
}

/** Several can have one name, so an agent names a project by its ID. */
export const projectCalled = <Project extends { id: string }>(
  projects: Array<Project>,
  id: string,
) => projects.find((project) => project.id === lower(id));
export const noProjectCalled = (id: string, kind: ProjectKind = "project") =>
  `There is no ${kind} with the ID “${id}”. It may be in Trash. Look with find_projects.`;

/** What stays when one goes to Trash. */
export const STAYS = {
  project: "Its issues and its pages",
  objective: "Its projects and its home page",
};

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
export const objectiveForModel = (row: ProjectRow) => ({
  kind: "objective" as const,
  ...valuesFor(row),
  completed: countProjects(row.projects),
});

type Stands = Omit<ProjectValues, "name" | "leadId" | "companyId"> & {
  name: string;
  lead: { name: string } | null;
  company: CustomerName | null;
};
/** What people and models read about each property, and which changes are about it. */
export const propertiesOf = (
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

export const sayMilestone = ({ name, dueOn }: { name: string; dueOn: string }) =>
  `${name}, ${dueOn}`;

/** Why a link or a project cannot be there. Of everything else the agent saw what stands there now. */
export function whyNot(input: ChangeProjectInput | ChangeObjectiveInput) {
  if (input.property === "project") {
    return noProjectCalled(input.projectId);
  }
  if (input.property === "customer") {
    return noCustomerCalled(input.to ?? "", "company");
  }
  return input.property === "link" && input.to.kind === "web" ? LINKED_ALREADY : NOT_FOUND;
}

export const NO_CUSTOMER_HERE = "Only a project has a customer. An objective has none.";
