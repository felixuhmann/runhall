import { useNavigate } from "react-router";
import { agentPath, onlyMePath } from "@/features/agents/model/address";
import { writing } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";

/** Begins a message to an agent with these words, in a new thread that the same people see. */
export function useInChat() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  return ({ agentId, isShared }: { agentId: string; isShared: boolean }, text: string) =>
    void navigate((isShared ? agentPath : onlyMePath)(workspace.id, agentId), {
      state: writing(text),
    });
}
