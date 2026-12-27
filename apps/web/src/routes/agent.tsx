import type { Agent } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Copy, Monitor, NotebookPen, Settings2, SquarePen } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { AgentChanges, AgentState } from "@/components/agent-activity";
import { LinkButton } from "@/components/buttons";
import { NewThread } from "@/components/chat/new-thread";
import { CopyAgentDialog } from "@/components/copy-agent-dialog";
import { Thread } from "@/components/chat/thread";
import { Loaded } from "@/components/feedback";
import { AgentFace } from "@/components/names";
import { NewerVersion } from "@/components/newer-version";
import { RowMenu } from "@/components/row-menu";
import { Screen } from "@/components/screen";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useShell } from "@/hooks/use-shell";
import {
  agentComputerPath,
  agentNotePath,
  agentPath,
  agentSettingsPath,
  agentsPath,
} from "@/lib/agents";
import { codeOf } from "@/lib/api";
import { conversationPath } from "@/lib/conversations";
import { agentQuery } from "@/lib/queries";
import { useConversation } from "@/lib/use-conversation";
import { LoadedScreen, UnknownScreen } from "@/routes/shell";

/** Opens on a new message. */
export function AgentScreen() {
  return (
    <AgentFrame isNew>
      {(agent) => (
        <NewThread
          key={agent.id}
          agent={agent}
          placeholder={`Write to ${agent.name}`}
          welcome={<Welcome agent={agent} />}
          below={<AgentChanges agentId={agent.id} />}
        />
      )}
    </AgentFrame>
  );
}

export function AgentThreadScreen() {
  const { workspace } = useShell();
  const { agentId = "", conversationId = "" } = useParams();
  const query = useConversation(workspace.id, conversationId);
  if (codeOf(query.error) === "not_found") {
    // The agent may be out of reach too, so nothing of it stays around this.
    return <UnknownScreen />;
  }
  return (
    <AgentFrame>
      {(agent) => (
        <Loaded query={query} workspace={workspace}>
          {(conversation) =>
            conversation.agent.id === agentId ? (
              <Thread
                key={conversation.id}
                conversation={conversation}
                isPublic={agent.access.kind === "public"}
              />
            ) : (
              <Navigate
                to={conversationPath(workspace.id, conversation.agent.id, conversation.id)}
                replace
              />
            )
          }
        </Loaded>
      )}
    </AgentFrame>
  );
}

/** What stands around every chat with one agent. */
function AgentFrame({
  isNew = false,
  children,
}: {
  /** Whether this already is the place for a new message. */
  isNew?: boolean;
  children: (agent: Agent) => ReactNode;
}) {
  const { workspace } = useShell();
  const { agentId = "" } = useParams();
  // The page for a new message says what the agent does right now.
  const query = useQuery({
    ...agentQuery(workspace.id, agentId),
    refetchInterval: isNew ? 5000 : false,
  });
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(agent) =>
        agent.yours ? (
          <Screen
            title={agent.name}
            mark={<AgentFace face={agent.face} />}
            workspace={workspace.name}
            trail={[{ label: "Agents", to: agentsPath(workspace.id) }]}
            isFilled
            actions={
              <>
                {isNew ? null : (
                  <div className="md:hidden">
                    <LinkButton
                      icon={SquarePen}
                      to={agentPath(workspace.id, agent.id)}
                      variant="outline"
                      size="sm"
                    >
                      <span className="sr-only">New message</span>
                    </LinkButton>
                  </div>
                )}
                {agent.canEdit ? (
                  <LinkButton
                    icon={Settings2}
                    to={agentSettingsPath(workspace.id, agent.id)}
                    variant="outline"
                    size="sm"
                  >
                    <span className="max-md:sr-only">Settings</span>
                  </LinkButton>
                ) : (
                  <LinkButton
                    icon={Monitor}
                    to={agentComputerPath(workspace.id, agent.id)}
                    variant="outline"
                    size="sm"
                  >
                    <span className="max-md:sr-only">Computer</span>
                  </LinkButton>
                )}
                <AgentMenu agent={agent} />
              </>
            }
            tools={agent.isNewer ? <NewerVersion agent={agent} yours={agent.yours} /> : undefined}
          >
            {children(agent)}
          </Screen>
        ) : (
          // An owner or admin can change what a teammate did not share with them, but not use it.
          <Navigate to={agentSettingsPath(workspace.id, agent.id)} replace />
        )
      }
    </LoadedScreen>
  );
}

/** What everyone who uses an agent can do with it, also without its settings. */
function AgentMenu({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const [isCopying, setIsCopying] = useState(false);
  return (
    <>
      <RowMenu name={agent.name}>
        <DropdownMenuItem render={<Link to={agentNotePath(workspace.id, agent.id)} />}>
          <NotebookPen />
          What it knows about you
        </DropdownMenuItem>
        {agent.access.kind === "private" ? (
          <DropdownMenuItem
            onClick={() => {
              setIsCopying(true);
            }}
          >
            <Copy />
            Copy as public agent
          </DropdownMenuItem>
        ) : null}
      </RowMenu>
      {isCopying ? (
        <CopyAgentDialog
          agent={agent}
          onClose={() => {
            setIsCopying(false);
          }}
        />
      ) : null}
    </>
  );
}

function Welcome({ agent: { id, name, face, job, creator, access, state } }: { agent: Agent }) {
  const { me, workspace } = useShell();
  return (
    <div className="mb-8 grid justify-items-center gap-3 text-center">
      <AgentFace face={face} isLarge />
      <h2 className="text-2xl font-medium tracking-tight wrap-anywhere md:text-3xl">{name}</h2>
      <AgentState state={state} />
      <p className="line-clamp-3 max-w-xl text-sm wrap-anywhere">{job}</p>
      <p className="text-sm text-muted-foreground">
        {creator.userId === me.user.id ? "You made it." : `${creator.name} made it.`}{" "}
        {access.kind === "public"
          ? "It reads with roles of its own, the same for everyone who uses it. Everyone who can use it sees a shared thread."
          : "It reads only the pages you can read, and only you see your threads."}
      </p>
      <Link
        to={agentNotePath(workspace.id, id)}
        className="text-sm underline underline-offset-4 hover:text-foreground"
      >
        What it knows about you
      </Link>
    </div>
  );
}
