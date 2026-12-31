import { api } from "@company/shared";
import type { Objective, Project } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const projectsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "projects"],
    queryFn: ({ signal }) => call(api.projects.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const projectQuery = (workspaceId: string, projectId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "project", projectId],
    queryFn: ({ signal }) =>
      call(api.projects.read, { param: { workspaceId, projectId } }, { signal }),
    refetchInterval: 5000,
  });

export const objectivesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "objectives"],
    queryFn: ({ signal }) => call(api.objectives.list, { param: { workspaceId } }, { signal }),
    refetchInterval: 5000,
  });

export const objectiveQuery = (workspaceId: string, objectiveId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "objective", objectiveId],
    queryFn: ({ signal }) =>
      call(api.objectives.read, { param: { workspaceId, objectiveId } }, { signal }),
    refetchInterval: 5000,
  });

/**
 * Every update of a project or an objective, the newest first. `latest` comes with the project every
 * few seconds, so only a newer one loads them all again.
 */
export const updatesQuery = (
  workspaceId: string,
  { kind, id, latest }: Pick<Project | Objective, "kind" | "id" | "latest">,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "updates", kind, id, latest?.id],
    queryFn: ({ signal }) =>
      kind === "project"
        ? call(api.projects.listUpdates, { param: { workspaceId, projectId: id } }, { signal })
        : call(api.objectives.listUpdates, { param: { workspaceId, objectiveId: id } }, { signal }),
    // Someone goes on reading while the newer one loads.
    placeholderData: (shown, query) => (query?.queryKey.includes(id) ? shown : undefined),
  });

/** Projects and objectives. */
export const trashedProjectsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "projects-trash"],
    queryFn: ({ signal }) => call(api.projects.listTrash, { param: { workspaceId } }, { signal }),
  });
