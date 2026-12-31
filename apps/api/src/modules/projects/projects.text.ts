import {
  NO_CUSTOMER,
  NO_UPDATE,
  customerName,
  dealState,
  healthName,
  projectKind,
  projectName,
  projectRef,
  projectStatus,
  projectStatusName,
  projectSummary,
  searchInput,
  workHealth,
} from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { z } from "zod";
import { idsInWords } from "../issues/filter-by-name.rules.ts";

const { progress } = projectSummary.shape;
const latest = z.object({ health: workHealth, by: z.string(), at: z.string() });
const described = projectName.extend({
  summary: z.string().nullable(),
  status: projectStatus,
  lead: z.string().nullable(),
  start: z.string().nullable(),
  target: z.string().nullable(),
  /** The newest update. */
  latest: latest.nullable(),
});
export const aProject = described.extend({
  kind: z.literal("project"),
  customer: customerName.nullable(),
  issues: progress,
  milestones: progress,
});
/** `completed` counts its projects. */
const anObjective = described.extend({ kind: z.literal("objective"), completed: progress });
const page = z.object({ id: z.string(), title: z.string() });

export const findProjectsTool = {
  input: z.object({
    kind: projectKind,
    words: searchInput.shape.query.optional(),
    customer: z.array(z.string()).optional(),
  }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    projects: z.array(z.discriminatedUnion("kind", [aProject, anObjective])),
  }),
};
export type FoundProject = z.infer<typeof findProjectsTool.output>["projects"][number];
const whole = {
  latest: latest.extend({ text: z.string() }).nullable(),
  /** Null when the reader cannot open it. */
  home: page.nullable(),
};
export const readProjectTool = {
  input: z.object({ kind: projectKind, id: z.string() }),
  output: z.discriminatedUnion("kind", [
    aProject.extend({
      ...whole,
      milestones: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          due: z.string(),
          issues: progress,
          /** It has issues, and all are closed, also as canceled or duplicates. */
          isDone: z.boolean(),
        }),
      ),
      objectives: z.array(projectName),
      /** The deals behind it. Amounts are in the currency itself. */
      deals: z.array(
        projectName.extend({
          state: dealState,
          once: z.number().nullable(),
          monthly: z.number().nullable(),
        }),
      ),
      links: z.array(
        z.union([
          /** `id` is of the link. */
          page.extend({ pageId: z.string() }),
          z.object({ id: z.string(), title: z.string(), url: z.string() }),
        ]),
      ),
    }),
    anObjective.extend({ ...whole, projects: z.array(aProject) }),
  ]),
};
/** What a tool that saves a project or an objective gives back. */
export const changedProject = z.object({ text: z.string(), project: projectRef });
export type ChangedProject = z.infer<typeof changedProject>;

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

/** What the tools found, as Markdown for the person who asked. */
export function projectsInWords(
  output: unknown,
  { escaped, oneLine }: Record<"escaped" | "oneLine", (text: string) => string>,
): string | null {
  const line = (it: FoundProject) =>
    [
      `- **${escaped(oneLine(it.name))}**`,
      projectStatusName[it.kind][it.status],
      it.latest ? healthName[it.latest.health] : NO_UPDATE,
      progressIn(it),
    ].join(" · ");
  const { data: found } = findProjectsTool.output.safeParse(output);
  if (found) {
    const { projects, total } = found;
    const more = total > projects.length ? `\n\nThe first ${projects.length} of ${total}.` : "";
    return projects.map(line).join("\n") + more || "It found none.";
  }
  const { data: project } = readProjectTool.output.safeParse(output);
  if (!project) {
    return null;
  }
  const { kind, summary, status, lead, start, target, latest: update, home } = project;
  const parts =
    project.kind === "objective"
      ? project.projects.map(line)
      : project.milestones.map(
          ({ name, due, issues, isDone }) =>
            `- **${escaped(name)}** · ${due} · ${done(issues)}${isDone ? " · Complete" : ""}`,
        );
  const links =
    project.kind === "objective"
      ? []
      : [
          ...project.links.map((link) =>
            "url" in link ? `- [${escaped(link.title)}](${link.url})` : `- <page:${link.pageId}>`,
          ),
          ...project.deals.map(({ id }) => `- <deal:${id}>`),
          ...project.objectives.map(({ name }) => `- Serves **${escaped(name)}**`),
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
