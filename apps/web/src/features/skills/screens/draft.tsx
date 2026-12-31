import { useQuery } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Loaded } from "@/components/common/feedback";
import { KeptText } from "@/components/common/kept-text";
import { Screen } from "@/components/common/screen";
import { agentQuery } from "@/features/agents/api/queries";
import { agentPath, agentsPath } from "@/features/agents/model/address";
import { conversationPath } from "@/features/chat/model/address";
import { recordingQuery } from "@/features/skills/api/queries";
import { DraftState } from "@/features/skills/components/draft-state";
import { RecordedActions } from "@/features/skills/components/recorded-actions";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

const KEPT_MS = 24 * 60 * 60 * 1000;

/** The draft of a skill beside what its person did while they recorded. */
export function DraftScreen() {
  const { workspace } = useShell();
  const { agentId = "", conversationId = "", recordingId = "" } = useParams();
  const agent = useQuery(agentQuery(workspace.id, agentId));
  const recording = useQuery({
    ...recordingQuery(workspace.id, recordingId),
    refetchInterval: ({ state }) => (state.data?.draft.state === "writing" ? 1000 : false),
  });
  const thread = conversationPath(workspace.id, agentId, conversationId);
  return (
    <Loaded
      query={agent}
      workspace={workspace}
      frame={(state) => (
        <Screen>
          {state}
          <KeptText />
        </Screen>
      )}
    >
      {({ name, access }) => (
        <Screen
          title="Draft skill"
          trail={[
            { label: "Agents", to: agentsPath(workspace.id) },
            { label: name, to: agentPath(workspace.id, agentId) },
          ]}
          isFilled
          actions={
            <LinkButton icon={MessageSquare} to={thread} variant="outline" size="sm">
              Thread
            </LinkButton>
          }
        >
          <Loaded
            query={recording}
            workspace={workspace}
            frame={(state) => (
              <div className="h-full overflow-y-auto px-4 pb-16 md:px-7">
                {state}
                <KeptText />
              </div>
            )}
          >
            {(it) => (
              <div className="h-full overflow-y-auto lg:overflow-hidden">
                <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-4 pt-4 pb-16 md:px-7 lg:h-full lg:grid-cols-5 lg:grid-rows-1 lg:py-0">
                  <div className="grid grid-cols-1 content-start gap-6 wrap-anywhere lg:col-span-3 lg:overflow-y-auto lg:px-1 lg:pt-4 lg:pb-16">
                    <p className="text-sm text-muted-foreground">
                      Only you see this draft and what you recorded. You can open both until{" "}
                      {formatInstant(new Date(Date.parse(it.at) + KEPT_MS).toISOString())}. Runhall
                      deletes them when you save or discard the draft, and otherwise within an hour
                      after that time.
                    </p>
                    <DraftState
                      recording={it}
                      thread={thread}
                      isPrivate={access.kind === "private"}
                    />
                  </div>
                  <RecordedActions actions={it.actions} />
                </div>
              </div>
            )}
          </Loaded>
        </Screen>
      )}
    </Loaded>
  );
}
