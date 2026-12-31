import type { Agent } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Copy, Monitor, NotebookPen, Settings2, SquarePen } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Loaded } from "@/components/common/feedback";
import { LoadedScreen, UnknownScreen } from "@/components/common/loaded-screen";
import { RowMenu } from "@/components/common/row-menu";
import { Screen } from "@/components/common/screen";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { AgentChanges, AgentState } from "@/features/agents/components/agent-activity";
import { CopyAgentDialog } from "@/features/agents/components/copy-agent-dialog";
import { NewerVersion } from "@/features/agents/components/newer-version";
import {
  agentComputerPath,
  agentNotePath,
  agentPath,
  agentSettingsPath,
  agentsPath,
} from "@/features/agents/model/agents";
import { useConversation } from "@/features/chat/api/stream";
import { NewThread } from "@/features/chat/components/new-thread";
import { Thread } from "@/features/chat/components/thread";
import { conversationPath } from "@/features/chat/model/conversations";
import { AgentFace } from "@/features/people/parts/names";
import { RoutineSpace } from "@/features/routines/components/routine-panel";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/call";
import { agentQuery } from "@/lib/queries";

/** Opens on a new message. */
export function AgentScreen() {
  const { workspace } = useShell();
  const { agentId = "" } = useParams();
  const isOnlyMe = useSearchParams()[0].get("for") === "me";
  // It says what the agent does right now.
  const query = useQuery({ ...agentQuery(workspace.id, agentId), refetchInterval: 5000 });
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
            actions={<AgentActions agent={agent} />}
            tools={agent.isNewer ? <NewerVersion agent={agent} yours={agent.yours} /> : undefined}
          >
            <RoutineSpace agent={agent} isShared={agent.access.kind === "public" && !isOnlyMe}>
              <NewThread
                key={`${agent.id} ${isOnlyMe}`}
                agent={agent}
                placeholder={`Write to ${agent.name}`}
                welcome={<Welcome agent={agent} />}
                below={<AgentChanges agentId={agent.id} />}
              />
            </RoutineSpace>
          </Screen>
        ) : (
          // An owner or admin can change what a teammate did not share with them, but not use it.
          <Navigate to={agentSettingsPath(workspace.id, agent.id)} replace />
        )
      }
    </LoadedScreen>
  );
}

/**
 * One thread, beside those of its agent or, without an agent in the address, beside those of all.
 * Both are this one screen, so that nothing in the thread is lost on the way to its agent.
 */
export function ThreadScreen() {
  const { workspace } = useShell();
  const { agentId, conversationId = "" } = useParams();
  const query = useConversation(workspace.id, conversationId);
  const { data: agent } = useQuery({
    ...agentQuery(workspace.id, agentId ?? ""),
    enabled: agentId !== undefined,
  });
  if (codeOf(query.error) === "not_found") {
    // The agent may be out of reach too, so nothing of it stays around this.
    return <UnknownScreen />;
  }
  const named = query.data?.agent ?? agent;
  return (
    <Screen
      {...(named && { title: named.name, mark: <AgentFace face={named.face} /> })}
      workspace={workspace.name}
      trail={[{ label: "Agents", to: agentsPath(workspace.id) }]}
      isFilled
      actions={
        agentId === undefined ? (
          named && (
            <LinkButton
              icon={ArrowRight}
              to={conversationPath(workspace.id, named.id, conversationId)}
              variant="outline"
              size="sm"
            >
              Open agent
            </LinkButton>
          )
        ) : agent ? (
          <AgentActions agent={agent} canWrite />
        ) : null
      }
      tools={
        agent?.yours && agent.isNewer ? (
          <NewerVersion agent={agent} yours={agent.yours} />
        ) : undefined
      }
    >
      <Loaded query={query} workspace={workspace}>
        {(conversation) =>
          agentId === undefined || conversation.agent.id === agentId ? (
            <RoutineSpace agent={conversation.agent} isShared={conversation.shared}>
              <Thread
                key={conversation.id}
                conversation={conversation}
                isPublic={conversation.agent.kind === "public"}
              />
            </RoutineSpace>
          ) : (
            <Navigate
              to={conversationPath(workspace.id, conversation.agent.id, conversation.id)}
              replace
            />
          )
        }
      </Loaded>
    </Screen>
  );
}

function AgentActions({
  agent,
  canWrite = false,
}: {
  agent: Agent;
  /** Whether a new message is somewhere else. */
  canWrite?: boolean;
}) {
  const { workspace } = useShell();
  return (
    <>
      {canWrite ? (
        <div className="lg:hidden">
          <LinkButton
            icon={SquarePen}
            to={agentPath(workspace.id, agent.id)}
            variant="outline"
            size="sm"
          >
            <span className="sr-only">New message</span>
          </LinkButton>
        </div>
      ) : null}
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
