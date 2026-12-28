import { describe, expect, it } from "vite-plus/test";
import { changeBy, lookupOf } from "./lookup.ts";

const project = { id: "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a", name: "App" };
const open = (output?: unknown) =>
  lookupOf({ toolName: "read_project", input: { projectId: project.id } }, output);
const find = (output?: unknown) =>
  lookupOf({ toolName: "find_projects", input: { words: " app " } }, output);

describe("a call about projects", () => {
  it("says what it looks for before it knows what it finds", () => {
    expect(find()).toEqual({ kind: "projects", query: "app", found: null });
    expect(find({ total: 0, projects: [] })).toEqual({ kind: "projects", query: "app", found: 0 });
    expect(open()).toEqual({ kind: "project", project: null, isDone: false });
    expect(open({ ...project, summary: null })).toEqual({ kind: "project", project, isDone: true });
    expect(open("There is no project.")).toEqual({ kind: "project", project: null, isDone: true });
  });

  it("says what was saved, or why nothing was", () => {
    const text = "Created the project “App”.";
    expect(changeBy({ tool: "create_project", output: { text, project, home: null } })).toEqual({
      kind: "project",
      isNew: true,
      text,
      project,
    });
    expect(changeBy({ tool: "change_project", output: "Enter a name." })).toEqual({
      kind: "project",
      isNew: false,
      text: "Enter a name.",
      project: null,
    });
  });
});
