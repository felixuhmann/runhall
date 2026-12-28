import { changeObjectiveInput, changeProjectInput, endpoints } from "@company/shared";
import type { ChangeObjectiveInput, ChangeProjectInput, Objective, Project } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useIsShown } from "@/hooks/use-is-shown";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api";
import { describeProjectRefusal } from "@/lib/projects";
import { objectiveQuery, projectQuery, useChange } from "@/lib/queries";

export type ProjectChange = ChangeProjectInput | ChangeObjectiveInput;

/** `now` is the project as it is, when somebody else changed the same thing meanwhile. */
export type Answer<Now> = { isSaved: true } | { isSaved: false; now: Now | null };

/**
 * Changes one thing about the project or the objective on the screen. `refusal` says why that did
 * not work, or a notice does when its author is on another screen by then.
 */
export function useProjectEdit<It extends Project | Objective>(project: It) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const isShown = useIsShown();
  const [refusal, setRefusal] = useState<string | null>(null);
  const { kind, id, name } = project;
  const workspaceId = workspace.id;
  const { mutateAsync, isPending } = useChange(
    workspaceId,
    async (input: ProjectChange) => {
      await (kind === "project"
        ? call(
            endpoints.changeProject,
            { workspaceId, projectId: id },
            changeProjectInput.parse(input),
          )
        : call(
            endpoints.changeObjective,
            { workspaceId, objectiveId: id },
            changeObjectiveInput.parse(input),
          ));
    },
    `project ${id}`,
  );
  return {
    send: (input: ProjectChange): Promise<Answer<It>> => {
      setRefusal(null);
      return mutateAsync(input).then(
        () => ({ isSaved: true }),
        (error: unknown) => {
          const { queryKey } =
            kind === "project" ? projectQuery(workspaceId, id) : objectiveQuery(workspaceId, id);
          // It has loaded again before this runs.
          const now = client.getQueryData<It>(queryKey) ?? project;
          const reason = describeProjectRefusal(error, input, now);
          if (isShown.current) {
            setRefusal(reason);
          } else {
            toast.error(`${name}: ${reason}`);
          }
          return { isSaved: false, now: codeOf(error) === "changed_elsewhere" ? now : null };
        },
      );
    },
    isPending,
    refusal,
    forget: () => {
      setRefusal(null);
    },
  };
}
export type ProjectEdit = ReturnType<typeof useProjectEdit<Project>>;
