import { changeObjectiveInput, changeProjectInput, endpoints } from "@company/shared";
import type { ChangeObjectiveInput, ChangeProjectInput, Objective, Project } from "@company/shared";
import { objectiveQuery, projectQuery } from "@/features/projects/api/queries";
import { describeProjectRefusal } from "@/features/projects/model/projects";
import { useEdit } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";

export type ProjectChange = ChangeProjectInput | ChangeObjectiveInput;

/** Changes one thing about the project or the objective on the screen. */
export function useProjectEdit<It extends Project | Objective>(project: It) {
  const { workspace } = useShell();
  const { kind, id } = project;
  const workspaceId = workspace.id;
  return useEdit<It, ProjectChange>({
    shown: project,
    query: kind === "project" ? projectQuery(workspaceId, id) : objectiveQuery(workspaceId, id),
    save: (input) =>
      kind === "project"
        ? call(
            endpoints.changeProject,
            { workspaceId, projectId: id },
            changeProjectInput.parse(input),
          )
        : call(
            endpoints.changeObjective,
            { workspaceId, objectiveId: id },
            changeObjectiveInput.parse(input),
          ),
    describe: describeProjectRefusal,
  });
}
export type ProjectEdit = ReturnType<typeof useProjectEdit<Project>>;
