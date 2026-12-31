import type { ProjectKind } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { changeBy, lookupOf } from "../tools/results.text.ts";

const project = { id: "0b7c1f7e-6d0c-4b53-9d0a-0a4f5d3c2b1a", name: "App" };
const open = (kind: ProjectKind, output?: unknown) =>
  lookupOf({ toolName: "read_project", input: { kind, id: project.id } }, output);
const find = (kind: ProjectKind, output?: unknown) =>
  lookupOf({ toolName: "find_projects", input: { kind, words: " app " } }, output);
const by = (tool: string, output: unknown) => changeBy({ tool, output });

describe.each(["project", "objective"] as const)("a call about a %s", (kind) => {
  it("says what it looks for before it knows what it finds", () => {
    const asked = { kind: "projects", of: kind, query: "app", filter: [] };
    expect(find(kind)).toEqual({ ...asked, found: null });
    expect(find(kind, { total: 0, projects: [] })).toEqual({ ...asked, found: 0 });
    const opened = { kind: "project", of: kind };
    expect(open(kind)).toEqual({ ...opened, project: null, isDone: false });
    expect(open(kind, { ...project, summary: null })).toEqual({ ...opened, project, isDone: true });
    expect(open(kind, "There is none.")).toEqual({ ...opened, project: null, isDone: true });
  });

  it("names the customer that it looks for", () => {
    const input = { kind, customer: [project.id, "none"] };
    expect(lookupOf({ toolName: "find_projects", input }, undefined)).toMatchObject({
      filter: ["A customer", "No customer"],
    });
  });

  it("says what was saved, or why nothing was", () => {
    const saved = { text: "Saved.", project: { ...project, kind } };
    const change = { kind: "project", ...saved };
    expect(by("create_project", { ...saved, home: null })).toEqual({ ...change, did: "created" });
    expect(by("post_update", saved)).toEqual({ ...change, did: "posted" });
    expect(by("change_project", "Enter a name.")).toEqual({
      kind: "project",
      did: "changed",
      text: "Enter a name.",
      project: null,
    });
  });
});
