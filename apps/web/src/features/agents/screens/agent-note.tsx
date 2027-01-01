import { useParams } from "react-router";
import { Loaded } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { KeptRecord, Shown } from "@/components/common/shown";
import { agentQuery, noteQuery } from "@/features/agents/api/queries";
import { NoteForm } from "@/features/agents/components/note-form";
import { agentPath, agentsPath } from "@/features/agents/model/address";
import { useShell } from "@/hooks/use-shell";

/** What an agent knows about whoever opens this. */
export function AgentNote() {
  const { workspace } = useShell();
  const { agentId = "" } = useParams();
  return (
    <KeptRecord query={noteQuery(workspace.id, agentId)}>
      {(noteLoaded, noteGone) => (
        <Shown query={agentQuery(workspace.id, agentId)}>
          {(agent, agentGone) => (
            <Screen
              title={`What ${agent.name} knows about you`}
              trail={[
                { label: "Agents", to: agentsPath(workspace.id) },
                { label: agent.name, to: agentPath(workspace.id, agent.id) },
              ]}
            >
              <p className="text-sm wrap-anywhere text-muted-foreground">
                {agent.name} gets this note each time you begin something with it. Only you can open
                it, not even those who can change the agent.
                {agent.access.kind === "public"
                  ? " It counts in shared threads too, where others read the answers, so leave out anything sensitive."
                  : null}
              </p>
              <Loaded query={noteLoaded} workspace={workspace}>
                {(note) => (
                  <NoteForm
                    key={agent.id}
                    agent={agent}
                    note={note}
                    isGone={(noteGone ?? agentGone) !== null}
                  />
                )}
              </Loaded>
            </Screen>
          )}
        </Shown>
      )}
    </KeptRecord>
  );
}
