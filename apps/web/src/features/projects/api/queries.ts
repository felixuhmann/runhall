import { endpoints } from "@company/shared";
import type { Objective, Project } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

export const projectsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "projects"],
    queryFn: ({ signal }) => call(endpoints.projects, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

/** Also asks again after it went to Trash, so that it opens once someone restores it. */
export const projectQuery = (workspaceId: string, projectId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "project", projectId],
    queryFn: ({ signal }) => call(endpoints.project, { workspaceId, projectId }, null, signal),
    refetchInterval: 5000,
  });

export const objectivesQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "objectives"],
    queryFn: ({ signal }) => call(endpoints.objectives, { workspaceId }, null, signal),
    refetchInterval: 5000,
  });

export const objectiveQuery = (workspaceId: string, objectiveId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "objective", objectiveId],
    queryFn: ({ signal }) => call(endpoints.objective, { workspaceId, objectiveId }, null, signal),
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
        ? call(endpoints.projectUpdates, { workspaceId, projectId: id }, null, signal)
        : call(endpoints.objectiveUpdates, { workspaceId, objectiveId: id }, null, signal),
    // Someone goes on reading while the newer one loads.
    placeholderData: (shown, query) => (query?.queryKey.includes(id) ? shown : undefined),
  });

/** Projects and objectives. */
export const trashedProjectsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "projects-trash"],
    queryFn: ({ signal }) => call(endpoints.trashedProjects, { workspaceId }, null, signal),
  });
