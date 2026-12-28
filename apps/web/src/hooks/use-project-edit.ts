import { endpoints } from "@company/shared";
import type { ChangeProjectInput, Project } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useIsShown } from "@/hooks/use-is-shown";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api";
import { describeProjectRefusal } from "@/lib/projects";
import { projectQuery, useChange } from "@/lib/queries";

/** `now` is the project as it is, when somebody else changed the same thing meanwhile. */
export type Answer<Now = Project> = { isSaved: true } | { isSaved: false; now: Now | null };

/**
 * Changes one thing about the project on the screen. `refusal` says why that did not work, or a
 * notice does when its author is on another screen by then.
 */
export function useProjectEdit(project: Project) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const isShown = useIsShown();
  const [refusal, setRefusal] = useState<string | null>(null);
  const params = { workspaceId: workspace.id, projectId: project.id };
  const { mutateAsync, isPending } = useChange(
    workspace.id,
    (input: ChangeProjectInput) => call(endpoints.changeProject, params, input),
    `project ${project.id}`,
  );
  return {
    send: (input: ChangeProjectInput): Promise<Answer> => {
      setRefusal(null);
      return mutateAsync(input).then(
        () => ({ isSaved: true }),
        (error: unknown) => {
          const { queryKey } = projectQuery(workspace.id, project.id);
          // It has loaded again before this runs.
          const now = client.getQueryData(queryKey) ?? project;
          const reason = describeProjectRefusal(error, input, now.activity);
          if (isShown.current) {
            setRefusal(reason);
          } else {
            toast.error(`${project.name}: ${reason}`);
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
export type ProjectEdit = ReturnType<typeof useProjectEdit>;
