import type { Agent, ChosenTools } from "@company/shared";
import { useState } from "react";
import { toast } from "sonner";
import { useSetAgentTools } from "@/features/agents/api/mutations";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell } from "@/hooks/use-shell";

/** The tools that someone chooses for an agent, until they save or discard them. */
export function useToolsEdit(agent: Agent) {
  const { workspace } = useShell();
  const [edit, setEdit] = useState<{ base: number; tools: ChosenTools }>();
  const save = useSetAgentTools(workspace.id, agent.id, () => {
    setEdit(undefined);
  });
  const draft = useFormDraft(edit !== undefined, "");
  return {
    tools: edit?.tools ?? agent.newest.tools,
    isEditing: edit !== undefined,
    change: (tools: ChosenTools) => {
      setEdit({ base: edit?.base ?? agent.newest.number, tools });
    },
    save,
    submit: () => {
      if (edit) {
        save.mutate(edit, {
          onSuccess: () => {
            toast.success("Tools saved.");
          },
        });
      }
    },
    discard: () => {
      setEdit(undefined);
      save.reset();
    },
    draft,
  };
}
