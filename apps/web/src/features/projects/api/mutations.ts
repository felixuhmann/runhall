import { api, createObjectiveInput } from "@company/shared";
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
import { useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { editsOf, useChange, useConfirmedChange } from "@/lib/api/use-change";
import { projectQuery } from "./queries.ts";

export const changeProject = (workspaceId: string, projectId: string, input: ChangeProjectInput) =>
  call(api.projects.change, { param: { workspaceId, projectId }, json: input });

export const changeObjective = (
  workspaceId: string,
  objectiveId: string,
  input: ChangeObjectiveInput,
) => call(api.objectives.change, { param: { workspaceId, objectiveId }, json: input });

export const useCreateProject = (workspaceId: string, kind: ProjectKind) =>
  useChange(workspaceId, (input: CreateProjectInput): Promise<Project | Objective> =>
    kind === "project"
      ? call(api.projects.create, { param: { workspaceId }, json: input })
      : call(api.objectives.create, {
          param: { workspaceId },
          json: createObjectiveInput.parse(input),
        }),
  );

export const useTrashProject = (workspaceId: string, kind: ProjectKind, id: string) =>
  useConfirmedChange(
    workspaceId,
    (it: { kind: ProjectKind; id: string }) =>
      it.kind === "project"
        ? call(api.projects.trash, { param: { workspaceId, projectId: it.id } })
        : call(api.objectives.trash, { param: { workspaceId, objectiveId: it.id } }),
    { kind, id },
    editsOf(id),
  );

export const useRestoreProject = (workspaceId: string, kind: ProjectKind, id: string) =>
  useChange(workspaceId, async () => {
    await (kind === "project"
      ? call(api.projects.restore, { param: { workspaceId, projectId: id } })
      : call(api.objectives.restore, { param: { workspaceId, objectiveId: id } }));
  });

/**
 * `seen` is how the milestone stood for whoever deletes it. `onRefused` gets the project as it is after
 * a refusal, when it has loaded again.
 */
export function useDeleteMilestone(
  workspaceId: string,
  projectId: string,
  id: string,
  seen: MilestoneInput,
  onRefused: (now: Project | undefined) => void,
) {
  const client = useQueryClient();
  const { mutateAsync, ...remove } = useConfirmedChange(
    workspaceId,
    (from: MilestoneInput) =>
      changeProject(workspaceId, projectId, { property: "milestone", id, from, to: null }),
    seen,
    editsOf(projectId),
  );
  return {
    ...remove,
    mutateAsync: () =>
      mutateAsync().catch((error: unknown) => {
        onRefused(client.getQueryData(projectQuery(workspaceId, projectId).queryKey));
        throw error;
      }),
  };
}

export const useRemoveFromObjective = (
  workspaceId: string,
  objectiveId: string,
  projectId: string,
) =>
  useConfirmedChange(
    workspaceId,
    (id: string) =>
      changeObjective(workspaceId, objectiveId, {
        property: "project",
        projectId: id,
        isServed: false,
      }),
    projectId,
    editsOf(objectiveId),
  );

export const usePostUpdate = (workspaceId: string, kind: ProjectKind, id: string) =>
  useChange(workspaceId, (input: PostUpdateInput) =>
    kind === "project"
      ? call(api.projects.postUpdate, { param: { workspaceId, projectId: id }, json: input })
      : call(api.objectives.postUpdate, { param: { workspaceId, objectiveId: id }, json: input }),
  );
