import { endpoints } from "@company/shared";
import type { ApplySkillUpdateInput } from "@company/shared";
import { queryOptions } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";

/** Team skills, this person's own and those of agents they can use, also the archived ones. */
export const skillsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skills"],
    queryFn: ({ signal }) => call(endpoints.skills, { workspaceId }, null, signal),
  });

export const skillQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill", skillId],
    queryFn: ({ signal }) => call(endpoints.skill, { workspaceId, skillId }, null, signal),
  });

export const skillVersionsQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-versions", skillId],
    queryFn: ({ signal }) => call(endpoints.skillVersions, { workspaceId, skillId }, null, signal),
  });

/** A version of a skill never changes, and neither do its files. */
export const skillVersionQuery = (workspaceId: string, skillId: string, number: number) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-version", skillId, number],
    queryFn: ({ signal }) =>
      call(endpoints.skillVersion, { workspaceId, skillId, number: String(number) }, null, signal),
    staleTime: Infinity,
  });

export const skillFileQuery = (
  workspaceId: string,
  skillId: string,
  number: number,
  path: string,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-file", skillId, number, path],
    queryFn: ({ signal }) =>
      call(endpoints.skillFile, { workspaceId, skillId, number: String(number) }, { path }, signal),
    staleTime: Infinity,
  });

/** What an update from one version to one commit changes. Neither ever changes. */
export const skillUpdateQuery = (
  workspaceId: string,
  skillId: string,
  update: ApplySkillUpdateInput,
) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-update", skillId, update],
    queryFn: ({ signal }) => call(endpoints.skillUpdate, { workspaceId, skillId }, update, signal),
    staleTime: Infinity,
  });

/**
 * Looks for an update while someone has the skill open. The server asks the source at most once an
 * hour. It sits outside the workspace, so that no other change repeats it.
 */
export const skillCheckQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: ["skill-check", workspaceId, skillId],
    queryFn: async ({ client, signal }) => {
      const checked = await call(
        endpoints.checkSkill,
        { workspaceId, skillId },
        { isAsked: false },
        signal,
      );
      client.setQueryData(skillQuery(workspaceId, skillId).queryKey, checked);
      return null;
    },
    staleTime: 60_000,
    retry: false,
  });

export const recordingQuery = (workspaceId: string, recordingId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "recording", recordingId],
    queryFn: ({ signal }) => call(endpoints.recording, { workspaceId, recordingId }, null, signal),
    // Nothing of a draft stays in the browser once its screen is closed.
    gcTime: 0,
  });
