import { endpoints } from "@company/shared";
import type {
  ApplySkillUpdateInput,
  CopySkillInput,
  CreateSkillInput,
  InstallSkillsInput,
  PreviewSkillsInput,
  SaveSkillInput,
  Skill,
} from "@company/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { codeOf } from "@/lib/api/refusal";
import { sendAndShow } from "@/lib/api/send-and-show";
import { useChange } from "@/lib/api/use-change";
import { skillQuery } from "./queries.ts";

/** Looks at what a link or an upload holds. It adds nothing yet. */
export const usePreviewSkills = (workspaceId: string) =>
  useMutation({
    mutationFn: (input: PreviewSkillsInput) =>
      call(endpoints.previewSkills, { workspaceId }, input),
  });

export const useInstallSkills = (workspaceId: string) =>
  useChange(workspaceId, (input: InstallSkillsInput) =>
    call(endpoints.installSkills, { workspaceId }, input),
  );

export const useCreateSkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, (input: CreateSkillInput) =>
    call(endpoints.createSkill, { workspaceId, skillId }, input),
  );

export const useCopySkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, (input: CopySkillInput) =>
    call(endpoints.copySkill, { workspaceId, skillId }, input),
  );

/** `onSaved` runs once the answer is in the cache, before everything loads again. */
export function useSaveSkill(workspaceId: string, skillId: string, onSaved: () => void) {
  const client = useQueryClient();
  const query = skillQuery(workspaceId, skillId);
  return useChange(workspaceId, async (input: SaveSkillInput) => {
    try {
      const saved = await sendAndShow(client, query, () =>
        call(endpoints.saveSkill, { workspaceId, skillId }, input),
      );
      onSaved();
      return saved;
    } catch (error) {
      if (codeOf(error) === "changed_elsewhere") {
        // The next Save goes on top of the newer one, so it waits until that is here.
        await client.refetchQueries(query);
      }
      throw error;
    }
  });
}

/** Asks the source at once whether there is something newer. */
export function useCheckSkill(
  workspaceId: string,
  skillId: string,
  onChecked: (found: Skill) => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(endpoints.checkSkill, { workspaceId, skillId }, { isAsked: true }),
    onSuccess: (found) => {
      client.setQueryData(skillQuery(workspaceId, skillId).queryKey, found);
      onChecked(found);
    },
  });
}

export const useApplySkillUpdate = (
  workspaceId: string,
  skillId: string,
  update: ApplySkillUpdateInput,
) =>
  useChange(workspaceId, () => call(endpoints.applySkillUpdate, { workspaceId, skillId }, update));

/** `onLoaded` gets the ZIP file as Base64. */
export const useDownloadSkill = (
  workspaceId: string,
  skillId: string,
  number: number,
  { onLoaded, onError }: { onLoaded: (content: string) => void; onError: (error: Error) => void },
) =>
  useMutation({
    mutationFn: () =>
      call(endpoints.skillZip, { workspaceId, skillId, number: String(number) }, null),
    onSuccess: ({ content }) => {
      onLoaded(content);
    },
    onError,
  });

export const useArchiveSkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, () => call(endpoints.archiveSkill, { workspaceId, skillId }, null));

/** `onSaved` runs before everything loads again. */
export const useUnarchiveSkill = (
  workspaceId: string,
  skillId: string,
  onSaved: (saved: Skill) => void,
) =>
  useChange(workspaceId, async () => {
    onSaved(await call(endpoints.unarchiveSkill, { workspaceId, skillId }, null));
  });

export const useMakeTeamSkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, () => call(endpoints.makeTeamSkill, { workspaceId, skillId }, null));

export const useSetSkillForAll = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, (forAll: boolean) =>
    call(endpoints.setSkillForAll, { workspaceId, skillId }, { forAll }),
  );

/** Switches it on or off for one agent. */
export const useSwitchSkill = (workspaceId: string, skillId: string, agentId: string) =>
  useChange(workspaceId, (isOn: boolean) =>
    call(endpoints.switchSkill, { workspaceId, skillId, agentId }, { isOn }),
  );

/** Makes a version like an older one. `base` is the one that is on screen as the newest. */
export const useRestoreSkill = (
  workspaceId: string,
  skillId: string,
  number: number,
  base: number,
) =>
  useChange(workspaceId, () =>
    call(endpoints.restoreSkill, { workspaceId, skillId, number: String(number) }, { base }),
  );
