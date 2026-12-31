import type { Agent } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Loaded } from "@/components/common/feedback";
import { Badge } from "@/components/ui/badge";
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { agentChangesQuery } from "@/features/agents/api/queries";
import { pagePath } from "@/features/pages/model/address";
import { ThreadLink } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

const STATES = {
  working: { label: "Working", variant: "default" },
  waiting: { label: "Waiting for a person", variant: "secondary" },
  idle: { label: "Idle", variant: "outline" },
} as const;

/** What an agent does right now, in the threads that this person can open. */
export function AgentState({ state }: Pick<Agent, "state">) {
  const { label, variant } = STATES[state];
  return <Badge variant={variant}>{label}</Badge>;
}

/** The pages that an agent changed last. Nothing before its first one. */
export function AgentChanges({ agentId }: { agentId: string }) {
  const { workspace } = useShell();
  const query = useQuery(agentChangesQuery(workspace.id, agentId));
  return (
    <Loaded query={query}>
      {(changes) =>
        changes.length > 0 ? (
          <section className="mt-8 grid grid-cols-1 gap-2">
            <h3 className="text-sm font-medium">Changed lately</h3>
            <ItemGroup>
              {changes.map(({ page, at, thread }) => (
                <div key={page.id} role="listitem">
                  <Item variant="outline" size="xs">
                    <ItemContent className="min-w-0">
                      <ItemTitle className="max-w-full">
                        <Link
                          to={pagePath(workspace.id, page.id)}
                          className="truncate underline-offset-4 hover:underline"
                        >
                          {page.title}
                        </Link>
                      </ItemTitle>
                    </ItemContent>
                    <span className="text-xs text-muted-foreground">
                      {formatInstant(at)}
                      {thread ? " · " : null}
                      <ThreadLink thread={thread} />
                    </span>
                  </Item>
                </div>
              ))}
            </ItemGroup>
          </section>
        ) : null
      }
    </Loaded>
  );
}
