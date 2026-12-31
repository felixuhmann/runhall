import { createObjectiveInput, endpoints } from "@company/shared";
import type {
  ChangeObjectiveInput,
  ChangeProjectInput,
  CreateProjectInput,
  MilestoneInput,
  Objective,
  PostUpdateInput,
  Project,
  ProjectKind,
} from "@company/shared";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";

export const changeProject = (workspaceId: string, projectId: string, input: ChangeProjectInput) =>
  call(endpoints.changeProject, { workspaceId, projectId }, input);

export const changeObjective = (
  workspaceId: string,
  objectiveId: string,
  input: ChangeObjectiveInput,
) => call(endpoints.changeObjective, { workspaceId, objectiveId }, input);

export const useCreateProject = (workspaceId: string, kind: ProjectKind) =>
  useChange(workspaceId, (input: CreateProjectInput): Promise<Project | Objective> =>
    kind === "project"
      ? call(endpoints.createProject, { workspaceId }, input)
      : call(endpoints.createObjective, { workspaceId }, createObjectiveInput.parse(input)),
  );

export const useTrashProject = (workspaceId: string, kind: ProjectKind, id: string) =>
  useChange(workspaceId, () =>
    kind === "project"
      ? call(endpoints.trashProject, { workspaceId, projectId: id }, null)
      : call(endpoints.trashObjective, { workspaceId, objectiveId: id }, null),
  );

export const useRestoreProject = (workspaceId: string, kind: ProjectKind, id: string) =>
  useChange(workspaceId, async () => {
    await (kind === "project"
      ? call(endpoints.restoreProject, { workspaceId, projectId: id }, null)
      : call(endpoints.restoreObjective, { workspaceId, objectiveId: id }, null));
  });

/** `seen` is how the milestone stood for whoever deletes it. */
export const useDeleteMilestone = (
  workspaceId: string,
  projectId: string,
  id: string,
  seen: MilestoneInput,
) =>
  useChange(workspaceId, () =>
    changeProject(workspaceId, projectId, { property: "milestone", id, from: seen, to: null }),
  );

export const useRemoveFromObjective = (
  workspaceId: string,
  objectiveId: string,
  projectId: string,
) =>
  useChange(workspaceId, () =>
    changeObjective(workspaceId, objectiveId, { property: "project", projectId, isServed: false }),
  );

export const usePostUpdate = (workspaceId: string, kind: ProjectKind, id: string) =>
  useChange(workspaceId, (input: PostUpdateInput) =>
    kind === "project"
      ? call(endpoints.postProjectUpdate, { workspaceId, projectId: id }, input)
      : call(endpoints.postObjectiveUpdate, { workspaceId, objectiveId: id }, input),
  );
