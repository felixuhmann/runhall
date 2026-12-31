import type { ListedRoutine } from "@company/shared";
import { useNavigate } from "react-router";
import { agentPath, onlyMePath } from "@/features/agents/model/address";
import { writing } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";

/** Its agent changes it, in a new thread that the same people see. */
export function useEdit({ name, isShared, agent }: ListedRoutine) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  return () =>
    void navigate((isShared ? agentPath : onlyMePath)(workspace.id, agent.id), {
      state: writing(`Edit your routine “${name}”: `),
    });
}
