import {
  projectName,
  projectStatus,
  projectStatusName,
  projectSummary,
  searchInput,
} from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { z } from "zod";

const { progress } = projectSummary.shape;
const described = projectName.extend({
  summary: z.string().nullable(),
  status: projectStatus,
  lead: z.string().nullable(),
  start: z.string().nullable(),
  target: z.string().nullable(),
  issues: progress,
  milestones: progress,
});
const page = z.object({ id: z.string(), title: z.string() });

export const findProjectsTool = {
  input: z.object({ words: searchInput.shape.query.optional() }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    projects: z.array(described),
  }),
};
export const readProjectTool = {
  input: z.object({ projectId: z.string() }),
  output: described.extend({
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
    /** Null when the reader cannot open it. */
    home: page.nullable(),
    links: z.array(
      z.union([
        /** `id` is of the link. */
        page.extend({ pageId: z.string() }),
        z.object({ id: z.string(), title: z.string(), url: z.string() }),
      ]),
    ),
  }),
};
/** What a tool that saves a project gives back. */
export const changedProject = z.object({ text: z.string(), project: projectName });
export type ChangedProject = z.infer<typeof changedProject>;

export function projectLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  if (toolName === "find_projects") {
    const { data: call } = findProjectsTool.input.safeParse(input);
    const { data: result } = findProjectsTool.output.safeParse(output);
    return call
      ? { kind: "projects", query: call.words ?? null, found: result?.total ?? null }
      : null;
  }
  return toolName === "read_project"
    ? {
        kind: "project",
        project: projectName.safeParse(output).data ?? null,
        isDone: output !== undefined,
      }
    : null;
}

export function projectChange(tool: string, output: unknown): Change | null {
  if (tool !== "create_project" && tool !== "change_project") {
    return null;
  }
  const saved = changedProject.safeParse(output).data;
  return {
    kind: "project",
    isNew: tool === "create_project",
    ...(saved ?? { text: String(output), project: null }),
  };
}

const done = ({ done: closed, of }: z.infer<typeof progress>) => `${closed} of ${of} issues`;

/** What the tools found, as Markdown for the person who asked. */
export function projectsInWords(
  output: unknown,
  { escaped, oneLine }: Record<"escaped" | "oneLine", (text: string) => string>,
): string | null {
  const { data: found } = findProjectsTool.output.safeParse(output);
  if (found) {
    const { projects, total } = found;
    const lines = projects.map(({ name, status, issues }) =>
      [`- **${escaped(oneLine(name))}**`, projectStatusName[status], done(issues)].join(" · "),
    );
    const more =
      total > projects.length ? `\n\nThe first ${projects.length} of ${total} projects.` : "";
    return lines.join("\n") + more || "It found no projects.";
  }
  const { data: project } = readProjectTool.output.safeParse(output);
  if (!project) {
    return null;
  }
  const { summary, status, lead, start, target, issues, milestones, home, links } = project;
  return [
    ...(summary ? [summary] : []),
    [
      projectStatusName[status],
      ...(lead ? [lead] : []),
      ...(start ? [`from ${start}`] : []),
      ...(target ? [`until ${target}`] : []),
      done(issues),
    ].join(" · "),
    [
      ...milestones.map(
        ({ name, due, issues: own, isDone }) =>
          `- **${escaped(name)}** · ${due} · ${done(own)}${isDone ? " · Complete" : ""}`,
      ),
      ...(home ? [`- <page:${home.id}>`] : []),
      ...links.map((link) =>
        "url" in link ? `- [${escaped(link.title)}](${link.url})` : `- <page:${link.pageId}>`,
      ),
    ].join("\n"),
  ].join("\n\n");
}
