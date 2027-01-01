import { useQuery } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { LoadedScreen, UnknownScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { AddressTabs } from "@/components/common/screen-tabs";
import { agentQuery } from "@/features/agents/api/queries";
import { GeneralTab } from "@/features/agents/components/general-tab";
import { RolesTab } from "@/features/agents/components/roles-tab";
import { SharingTab } from "@/features/agents/components/sharing-tab";
import { ToolList } from "@/features/agents/components/tool-list";
import { ToolRules } from "@/features/agents/components/tool-rules";
import { VersionsTab } from "@/features/agents/components/versions-tab";
import type { TabProps } from "@/features/agents/hooks/use-tab-draft";
import { agentPath, agentSettingsPath, agentsPath } from "@/features/agents/model/address";
import { ComputerSettings } from "@/features/computers/components/computer-settings";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";

const general = { path: "", label: "General", Content: GeneralTab };
function Tools({ agent }: TabProps) {
  return (
    <div className="grid gap-6">
      <ToolList agent={agent} />
      <ToolRules agent={agent} />
    </div>
  );
}
const toolsTab = { path: "tools", label: "Tools", Content: Tools };
const versions = { path: "versions", label: "Versions", Content: VersionsTab };
const computer = { path: "computer", label: "Computer", Content: ComputerSettings };
/** A private agent is shared with people. A public one has roles instead. */
const tabsOf = {
  private: [
    general,
    { path: "sharing", label: "Sharing", Content: SharingTab },
    toolsTab,
    versions,
    computer,
  ],
  public: [
    general,
    { path: "roles", label: "Roles", Content: RolesTab },
    toolsTab,
    versions,
    computer,
  ],
};

/** Each tab has an address, so that leaving one with unsaved changes asks like leaving the screen. */
export function AgentSettings() {
  const { workspace } = useShell();
  const { agentId = "", tab = "" } = useParams();
  const query = useQuery(agentQuery(workspace.id, agentId));
  const [hasDraft, setHasDraft] = useState(false);
  return (
    // Losing the agent must not take away text that is saved nowhere. Its writer can still copy it.
    <LoadedScreen query={query} isKept={hasDraft}>
      {(agent) => {
        // Whoever only uses it still has a computer to look after, and maybe text to copy.
        const tabs = agent.canEdit || hasDraft ? tabsOf[agent.access.kind] : [computer];
        const open = tabs.find(({ path }) => path === tab);
        const isGone = codeOf(query.error) === "not_found" || (!agent.canEdit && open !== computer);
        if (!open || (isGone && !hasDraft)) {
          return <UnknownScreen />;
        }
        return (
          <Screen
            title="Settings"
            trail={[
              { label: "Agents", to: agentsPath(workspace.id) },
              ...(agent.yours
                ? [{ label: agent.name, to: agentPath(workspace.id, agent.id) }]
                : []),
            ]}
            actions={
              agent.yours && !isGone ? (
                <LinkButton
                  icon={MessageSquare}
                  to={agentPath(workspace.id, agent.id)}
                  variant="outline"
                  size="sm"
                >
                  Open chat
                </LinkButton>
              ) : null
            }
          >
            <div className="flex items-center gap-3">
              <AgentFace face={agent.face} isLarge />
              <div className="grid min-w-0 gap-0.5">
                <h2 className="truncate text-lg font-semibold">{agent.name}</h2>
                <p className="truncate text-sm text-muted-foreground">
                  {agent.access.kind === "public" ? "Public" : "Private"} · Made by{" "}
                  {agent.creator.name}
                </p>
              </div>
            </div>
            <AddressTabs
              base={agentSettingsPath(workspace.id, agent.id)}
              tabs={tabs}
              open={open.path}
            >
              <open.Content key={agent.id} agent={agent} isGone={isGone} onDraft={setHasDraft} />
            </AddressTabs>
          </Screen>
        );
      }}
    </LoadedScreen>
  );
}
