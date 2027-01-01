import { useQuery } from "@tanstack/react-query";
import { use } from "react";
import { useSetDriver } from "@/features/computers/api/mutations";
import { desktopQuery } from "@/features/computers/api/queries";
import { isWatched } from "@/features/computers/model/desktop";
import { ComputerContext } from "@/features/computers/parts/computer-context";
import { useShell } from "@/hooks/use-shell";

/** The computer of an agent as it is now, who has control of it, and what changes that. */
export function useDesktop(agentId: string, conversationId: string) {
  const { workspace } = useShell();
  const context = use(ComputerContext);
  const query = useQuery({
    ...desktopQuery(workspace.id, conversationId),
    refetchInterval: ({ state: { data } }) =>
      data?.state === "awake" && data.recording ? 1000 : 2000,
  });
  const change = useSetDriver(workspace.id, conversationId, (shown) => {
    if (shown.state === "awake" && shown.driver?.isYou) {
      context?.setWatched(agentId);
    }
  });
  const desktop = query.data?.state === "awake" ? query.data : null;
  const driver = desktop?.driver;
  return {
    query,
    desktop,
    driver,
    /** Whether this person has it. */
    control: driver?.isYou === true,
    isWatching: desktop !== null && !driver && isWatched(desktop, agentId, context?.watched),
    change,
  };
}
