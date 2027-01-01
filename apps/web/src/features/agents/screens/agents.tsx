import { useQuery } from "@tanstack/react-query";
import { Bot, MessagesSquare, Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { ShellOutlet } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { agentsQuery } from "@/features/agents/api/queries";
import { NewAgentDialog } from "@/features/agents/components/new-agent-dialog";
import { agentPath } from "@/features/agents/model/address";
import { ThreadList } from "@/features/threads/components/thread-list";
import { NewMessage, ThreadsSpace } from "@/features/threads/components/threads-sidebar";
import { useAreThreadsShown } from "@/features/threads/parts/threads-button";
import { useShell } from "@/hooks/use-shell";
import { useIsWide } from "@/hooks/use-wide";

/** Around every screen in Agents, so that the threads stay while the middle changes. */
export function AgentsFrame() {
  return (
    <ThreadsSpace>
      <ShellOutlet />
    </ThreadsSpace>
  );
}

function whereToChoose(areThreadsShown: boolean, areAgentsShown: boolean) {
  if (areThreadsShown && areAgentsShown) {
    return "Choose a thread on the right, or an agent on the left.";
  }
  if (areThreadsShown) {
    return "Choose a thread on the right.";
  }
  return areAgentsShown
    ? "Choose an agent on the left."
    : "Show your agents or threads with the buttons above.";
}

/** Nothing is open yet. The agents are listed on the left, and their threads on the right. */
export function AllAgents() {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const isWide = useIsWide();
  const [isAdding, setIsAdding] = useState(false);
  const query = useQuery(agentsQuery(workspace.id));
  const areThreadsShown = useAreThreadsShown();
  const { open: areAgentsShown } = useSidebar();
  const hasAgents = query.data?.some(({ canUse }) => canUse) === true;
  return (
    <Screen
      title="All agents"
      isFilled
      actions={hasAgents && !isWide ? <NewMessage agentId={null} /> : null}
    >
      <Loaded query={query}>
        {(agents) => {
          if (!hasAgents) {
            return (
              <div className="grid h-full">
                <EmptyState
                  icon={Bot}
                  title={agents.length > 0 ? "No agents you can chat with yet" : "No agents yet"}
                  body="An agent does one kind of work the way you want it, such as payroll questions or weekly reports. Tell it once how. A public one is for the team and reads with roles of its own. A private one is yours, to use and to share."
                >
                  <Button
                    size="sm"
                    onClick={() => {
                      setIsAdding(true);
                    }}
                  >
                    <Plus aria-hidden data-icon="inline-start" />
                    New agent
                  </Button>
                </EmptyState>
              </div>
            );
          }
          if (isWide) {
            return (
              <div className="grid h-full">
                <EmptyState
                  icon={MessagesSquare}
                  title="Nothing open"
                  body={whereToChoose(areThreadsShown, areAgentsShown)}
                />
              </div>
            );
          }
          return (
            <div className="h-full overflow-y-auto bg-sidebar">
              <ThreadList agentId={null} />
            </div>
          );
        }}
      </Loaded>
      {/* Not where the button is, which goes away as soon as there is an agent. */}
      <NewAgentDialog
        isOpen={isAdding}
        onOpenChange={setIsAdding}
        onCreated={({ id }) => void navigate(agentPath(workspace.id, id))}
      />
    </Screen>
  );
}
