import { api } from "@company/shared";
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
      call(api.skills.preview, { param: { workspaceId }, json: input }),
  });

export const useInstallSkills = (workspaceId: string) =>
  useChange(workspaceId, (input: InstallSkillsInput) =>
    call(api.skills.install, { param: { workspaceId }, json: input }),
  );

export const useCreateSkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, (input: CreateSkillInput) =>
    call(api.skills.create, { param: { workspaceId, skillId }, json: input }),
  );

export const useCopySkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, (input: CopySkillInput) =>
    call(api.skills.copy, { param: { workspaceId, skillId }, json: input }),
  );

/** `onSaved` runs once the answer is in the cache, before everything loads again. */
export function useSaveSkill(
  workspaceId: string,
  skillId: string,
  onSaved: (saved: Skill, input: SaveSkillInput) => void,
) {
  const client = useQueryClient();
  const query = skillQuery(workspaceId, skillId);
  return useChange(workspaceId, async (input: SaveSkillInput) => {
    try {
      const saved = await sendAndShow(client, query, () =>
        call(api.skills.save, { param: { workspaceId, skillId }, json: input }),
      );
      onSaved(saved, input);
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
    mutationFn: () =>
      call(api.skills.check, { param: { workspaceId, skillId }, json: { isAsked: true } }),
    onSuccess: (found) => {
      client.setQueryData(skillQuery(workspaceId, skillId).queryKey, found);
      onChecked(found);
    },
  });
}

/** `onApplied` runs before everything loads again, because nothing offers the update after that. */
export const useApplySkillUpdate = (
  workspaceId: string,
  skillId: string,
  update: ApplySkillUpdateInput,
  onApplied: (saved: Skill) => void,
) =>
  useChange(workspaceId, async () => {
    onApplied(
      await call(api.skills.applyUpdate, { param: { workspaceId, skillId }, json: update }),
    );
  });

/** `onLoaded` gets the ZIP file as Base64. */
export const useDownloadSkill = (
  workspaceId: string,
  skillId: string,
  number: number,
  { onLoaded, onError }: { onLoaded: (content: string) => void; onError: (error: Error) => void },
) =>
  useMutation({
    mutationFn: () =>
      call(api.skills.zip, { param: { workspaceId, skillId, number: String(number) } }),
    onSuccess: ({ content }) => {
      onLoaded(content);
    },
    onError,
  });

export const useArchiveSkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, () => call(api.skills.archive, { param: { workspaceId, skillId } }));

/** `onSaved` runs before everything loads again. */
export const useUnarchiveSkill = (
  workspaceId: string,
  skillId: string,
  onSaved: (saved: Skill) => void,
) =>
  useChange(workspaceId, async () => {
    onSaved(await call(api.skills.unarchive, { param: { workspaceId, skillId } }));
  });

export const useMakeTeamSkill = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, () => call(api.skills.shareWithTeam, { param: { workspaceId, skillId } }));

export const useSetSkillForAll = (workspaceId: string, skillId: string) =>
  useChange(workspaceId, (forAll: boolean) =>
    call(api.skills.setForAll, { param: { workspaceId, skillId }, json: { forAll } }),
  );

/** Switches it on or off for one agent. */
export const useSwitchSkill = (workspaceId: string, skillId: string, agentId: string) =>
  useChange(workspaceId, (isOn: boolean) =>
    call(api.skills.setForAgent, { param: { workspaceId, skillId, agentId }, json: { isOn } }),
  );

/** Makes a version like an older one. `base` is the one that is on screen as the newest. */
export const useRestoreSkill = (
  workspaceId: string,
  skillId: string,
  number: number,
  base: number,
) =>
  useChange(workspaceId, () =>
    call(api.skills.restore, {
      param: { workspaceId, skillId, number: String(number) },
      json: { base },
    }),
  );
