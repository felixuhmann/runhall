import { endpoints } from "@company/shared";
import type { Agent, AgentTool, ToolRule } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { agentToolsQuery } from "@/features/agents/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";

const ruleName: Record<ToolRule, string> = { on: "On", ask: "Ask", off: "Off" };

/** Each choice is saved at once and holds from the next step, also in work that is under way. */
export function AgentTools({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  return (
    <div className="grid grid-cols-1 gap-4">
      <p className="text-sm text-muted-foreground">
        With Ask, {agent.name} shows a card with what it wants to do and waits until someone allows
        it. Connected tools start on Ask unless the server marks them as read-only.
      </p>
      <Loaded query={useQuery(agentToolsQuery(workspace.id, agent.id))}>
        {(tools) => (
          <ItemGroup>
            {tools.map((tool) => (
              <ToolRow key={tool.tool} agentId={agent.id} tool={tool} />
            ))}
          </ItemGroup>
        )}
      </Loaded>
    </div>
  );
}

type Grant = AgentTool["grants"][number];
const grantText = ({ by, scope }: Grant) =>
  scope === "everyone"
    ? `Always allowed by ${by}, for everyone`
    : scope === "person"
      ? `Always allowed by ${by}, for their own threads`
      : scope === "routine"
        ? `Allowed by ${by} in one routine`
        : `Allowed by ${by} in one thread`;

/** So many of the newest are listed. The rest are counted. */
const LISTED = 5;

function Allowed({ grants, children }: { grants: Array<Grant>; children: ReactNode }) {
  const rest = grants.length - LISTED;
  return (
    <ItemFooter className="flex-wrap">
      <ul className="grid gap-1 wrap-anywhere text-muted-foreground">
        {grants
          .toReversed()
          .slice(0, LISTED)
          .map((grant, index) => (
            <li key={index}>
              {grantText(grant)} · {formatInstant(grant.at)}
            </li>
          ))}
        {rest > 0 ? <li>and {rest} more</li> : null}
      </ul>
      {children}
    </ItemFooter>
  );
}

function ToolRow({
  agentId,
  tool: { tool, title, about, rule, choices, set, grants },
}: {
  agentId: string;
  tool: AgentTool;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const query = agentToolsQuery(workspace.id, agentId);
  const change = useChange(workspace.id, async (next: ToolRule) => {
    try {
      const target = { workspaceId: workspace.id, agentId, tool };
      const saved = await call(endpoints.setAgentTool, target, { rule: next, base: rule });
      client.setQueryData(query.queryKey, saved);
    } catch (error) {
      if (codeOf(error) === "changed_elsewhere") {
        // The message below names the rule as it is now.
        await client.refetchQueries({ queryKey: query.queryKey });
      }
      throw error;
    }
  });
  const [picked, setPicked] = useState<ToolRule>();
  const pick = (next: ToolRule) => {
    setPicked(next);
    change.mutate(next);
  };
  const items = choices.map((value) => ({ value, label: ruleName[value] }));
  return (
    <Item role="listitem" variant="outline">
      <ItemContent className="basis-0">
        <ItemTitle className="wrap-anywhere">{title}</ItemTitle>
        <ItemDescription className="wrap-anywhere">{about}</ItemDescription>
        {set ? (
          <ItemDescription>
            {ruleName[rule]} since {formatInstant(set.at)}, chosen by {set.by}
          </ItemDescription>
        ) : null}
      </ItemContent>
      <ItemActions>
        <Select
          items={items}
          value={change.isPending && picked ? picked : rule}
          disabled={change.isPending}
          onValueChange={(next) => {
            if (next && next !== rule) {
              pick(next);
            }
          }}
        >
          <SelectTrigger aria-label={title} className="w-20">
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            {items.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </ItemActions>
      {grants.length > 0 ? (
        <Allowed grants={grants}>
          <PendingButton
            icon={RotateCcw}
            variant="outline"
            size="sm"
            pending={change.isPending}
            onClick={() => {
              pick("ask");
            }}
          >
            Ask everywhere
          </PendingButton>
        </Allowed>
      ) : null}
      {change.error ? (
        <ErrorText>
          {codeOf(change.error) === "changed_elsewhere"
            ? `Someone else changed this tool. It is now ${ruleName[rule]}.`
            : explain(change.error)}
        </ErrorText>
      ) : null}
    </Item>
  );
}
