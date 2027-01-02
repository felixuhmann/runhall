import type { Agent, AgentVersion } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Loaded } from "@/components/common/feedback";
import { VersionItem } from "@/components/common/version-item";
import { ItemDescription, ItemGroup } from "@/components/ui/item";
import { useRestoreAgent } from "@/features/agents/api/mutations";
import { agentVersionsQuery } from "@/features/agents/api/queries";
import { isSameWork } from "@/features/agents/model/agent";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

export function VersionsTab({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const query = useQuery(agentVersionsQuery(workspace.id, agent.id));
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        New instructions, another model, other skills or other tools make a new version. Restoring
        an old one adds it again as the newest, so nothing is lost.
      </p>
      <Loaded query={query}>
        {(versions) => (
          <ItemGroup>
            {versions.map((version) => (
              <AgentVersionItem
                key={version.number}
                agent={agent}
                version={version}
                same={versions.find(
                  (older) =>
                    older.number < version.number &&
                    isSameWork(older, version) &&
                    JSON.stringify(older.tools) === JSON.stringify(version.tools),
                )}
              />
            ))}
          </ItemGroup>
        )}
      </Loaded>
    </div>
  );
}

function AgentVersionItem({
  agent,
  version: { number, instructions, model, skillIds, tools, by, at },
  same,
}: {
  agent: Agent;
  version: AgentVersion;
  /** The latest older one that says the same, usually because this one restored it. */
  same: AgentVersion | undefined;
}) {
  const { workspace } = useShell();
  const restore = useRestoreAgent(workspace.id, agent.id, number, agent.newest.number);
  const isCurrent = number === agent.newest.number;
  return (
    <VersionItem
      number={number}
      isCurrent={isCurrent}
      about={
        <ItemDescription className="wrap-anywhere">
          {by}, {formatInstant(at)} · {model?.model ?? "No model"}
          {skillIds.length > 0
            ? ` · ${skillIds.length === 1 ? "1 skill" : `${skillIds.length} skills`}`
            : null}
          {same ? ` · Same as version ${same.number}` : null}
        </ItemDescription>
      }
      show={{ text: "Instructions", label: `Instructions of version ${number}` }}
      restore={isCurrent ? null : restore}
    >
      <p className="border-t pt-3 text-sm wrap-anywhere whitespace-pre-wrap">{instructions}</p>
      {tools.length ? (
        <p className="text-sm wrap-anywhere">Tools: {tools.map((tool) => tool.name).join(", ")}</p>
      ) : null}
    </VersionItem>
  );
}
