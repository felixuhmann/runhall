import { api } from "@company/shared";
import type { ApplySkillUpdateInput } from "@company/shared";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { workspaceKey } from "@/lib/api/keys";
import { sendAndShow } from "@/lib/api/send-and-show";

/** Team skills, this person's own and those of agents they can use, also the archived ones. */
export const skillsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skills"],
    queryFn: ({ signal }) => call(api.skills.list, { param: { workspaceId } }, { signal }),
  });

/** Asks the server again, for something that must not rely on a list that is late or old. */
export function useLatestSkills(workspaceId: string) {
  const client = useQueryClient();
  return () => client.query(skillsQuery(workspaceId));
}

export const skillQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill", skillId],
    queryFn: ({ signal }) => call(api.skills.read, { param: { workspaceId, skillId } }, { signal }),
  });

export const skillVersionsQuery = (workspaceId: string, skillId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-versions", skillId],
    queryFn: ({ signal }) =>
      call(api.skills.listVersions, { param: { workspaceId, skillId } }, { signal }),
  });

/** A version of a skill never changes, and neither do its files. */
export const skillVersionQuery = (workspaceId: string, skillId: string, number: number) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "skill-version", skillId, number],
    queryFn: ({ signal }) =>
      call(
        api.skills.readVersion,
        { param: { workspaceId, skillId, number: String(number) } },
        { signal },
      ),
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
      call(
        api.skills.readFile,
        { param: { workspaceId, skillId, number: String(number) }, json: { path } },
        { signal },
      ),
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
    queryFn: ({ signal }) =>
      call(api.skills.readUpdate, { param: { workspaceId, skillId }, json: update }, { signal }),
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
      await sendAndShow(client, skillQuery(workspaceId, skillId), () =>
        call(
          api.skills.check,
          { param: { workspaceId, skillId }, json: { isAsked: false } },
          { signal },
        ),
      );
      return null;
    },
    staleTime: 60_000,
    retry: false,
  });

export const recordingQuery = (workspaceId: string, recordingId: string) =>
  queryOptions({
    queryKey: [...workspaceKey(workspaceId), "recording", recordingId],
    queryFn: ({ signal }) =>
      call(api.recordings.read, { param: { workspaceId, recordingId } }, { signal }),
    // Nothing of a draft stays in the browser once its screen is closed.
    gcTime: 0,
  });
