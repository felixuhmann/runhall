import type { Agent, AgentVersion } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, History } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Loaded } from "@/components/common/feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { useRestoreAgent } from "@/features/agents/api/mutations";
import { agentVersionsQuery } from "@/features/agents/api/queries";
import { isSameWork } from "@/features/agents/model/agent";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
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
              <VersionItem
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

function VersionItem({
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
    <Collapsible render={<Item variant="outline" role="listitem" />}>
      <ItemContent className="min-w-0 basis-full sm:basis-0">
        <ItemTitle>
          Version {number}
          {isCurrent ? <Badge variant="secondary">Current</Badge> : null}
        </ItemTitle>
        <ItemDescription className="wrap-anywhere">
          {by}, {formatInstant(at)} · {model?.model ?? "No model"}
          {skillIds.length > 0
            ? ` · ${skillIds.length === 1 ? "1 skill" : `${skillIds.length} skills`}`
            : null}
          {same ? ` · Same as version ${same.number}` : null}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Instructions of version ${number}`}
              className="group/show"
            />
          }
        >
          <ChevronRight
            aria-hidden
            data-icon="inline-start"
            className="transition-transform group-data-panel-open/show:rotate-90"
          />
          Instructions
        </CollapsibleTrigger>
        {isCurrent ? null : (
          <PendingButton
            icon={History}
            variant="outline"
            size="sm"
            aria-label={`Restore version ${number}`}
            pending={restore.isPending}
            onClick={() => {
              restore.mutate(undefined, {
                onSuccess: ({ newest }) =>
                  toast.success(`Version ${number} is back as version ${newest.number}.`),
                onError: (error) =>
                  toast.error(
                    codeOf(error) === "changed_elsewhere"
                      ? "Someone else just saved a newer version. Look at it before you restore."
                      : explain(error),
                  ),
              });
            }}
          >
            Restore
          </PendingButton>
        )}
      </ItemActions>
      <CollapsibleContent className="basis-full">
        <p className="border-t pt-3 text-sm wrap-anywhere whitespace-pre-wrap">{instructions}</p>
        {tools.length ? (
          <p className="text-sm wrap-anywhere">
            Tools: {tools.map((tool) => tool.name).join(", ")}
          </p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}
