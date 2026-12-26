import { endpoints } from "@company/shared";
import type { Agent } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Settings2, SquarePen } from "lucide-react";
import type { ReactNode } from "react";
import { Navigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/buttons";
import { NewThread } from "@/components/chat/new-thread";
import { Thread } from "@/components/chat/thread";
import { Loaded } from "@/components/feedback";
import { AgentFace } from "@/components/names";
import { Screen } from "@/components/screen";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { agentPath, agentSettingsPath, agentsPath } from "@/lib/agents";
import { call, codeOf } from "@/lib/api";
import { conversationPath } from "@/lib/ask";
import { explain } from "@/lib/messages";
import { agentQuery, useChange } from "@/lib/queries";
import { useConversation } from "@/lib/use-conversation";
import { LoadedScreen, UnknownScreen, useShell } from "@/routes/shell";

/** Opens on a new message. */
export function AgentScreen() {
  return (
    <AgentFrame isNew>
      {(agent) => (
        <NewThread
          key={agent.id}
          agent={agent}
          label="Message"
          placeholder={`Write to ${agent.name}`}
          welcome={<Welcome agent={agent} />}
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
      {() => (
        <Loaded query={query} workspace={workspace}>
          {(conversation) =>
            conversation.agent?.id === agentId ? (
              <Thread key={conversation.id} conversation={conversation} />
            ) : (
              <Navigate
                to={conversationPath(workspace.id, conversation.agent?.id ?? null, conversation.id)}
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
  return (
    <LoadedScreen query={useQuery(agentQuery(workspace.id, agentId))} workspace={workspace}>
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
                      New message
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
                    Settings
                  </LinkButton>
                ) : null}
              </>
            }
            tools={
              agent.yours.number < agent.newest.number ? <NewerVersion agent={agent} /> : undefined
            }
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

function NewerVersion({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const update = useChange(workspace.id, () =>
    call(
      endpoints.updateAgent,
      { workspaceId: workspace.id, agentId: agent.id },
      { version: agent.newest.number },
    ),
  );
  return (
    <div className="px-4 pb-2">
      <Alert role="status">
        <RefreshCw />
        <AlertDescription>
          {agent.newest.by} changed this agent. You use the version from before.
        </AlertDescription>
        <AlertAction>
          <PendingButton
            icon={RefreshCw}
            size="xs"
            variant="outline"
            pending={update.isPending}
            onClick={() => {
              update.mutate(undefined, {
                onSuccess: () =>
                  toast.success(`Your next message to ${agent.name} uses the newest version.`),
                onError: (error) => toast.error(explain(error)),
              });
            }}
          >
            Update
          </PendingButton>
        </AlertAction>
      </Alert>
    </div>
  );
}

function Welcome({ agent: { name, face, job, creator } }: { agent: Agent }) {
  const { me } = useShell();
  return (
    <div className="mb-8 grid justify-items-center gap-3 text-center">
      <AgentFace face={face} isLarge />
      <h2 className="text-2xl font-medium tracking-tight wrap-anywhere md:text-3xl">{name}</h2>
      <p className="line-clamp-3 max-w-xl text-sm wrap-anywhere">{job}</p>
      <p className="text-sm text-muted-foreground">
        {creator.userId === me.user.id ? "You made it." : `${creator.name} made it.`} It reads only
        the pages you can read, and only you see your threads.
      </p>
    </div>
  );
}
