import { isUnderWay } from "@company/shared";
import type { ConversationList as List } from "@company/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, CirclePause } from "lucide-react";
import { Link, useMatch } from "react-router";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { conversationPath } from "@/lib/ask";
import { explain, formatAgo } from "@/lib/messages";
import { conversationsQuery } from "@/lib/queries";

/**
 * This person's threads with one agent, or with Ask when that is null. A mark shows which are still
 * working or paused.
 */
export function ConversationList({
  workspaceId,
  agentId,
}: {
  workspaceId: string;
  agentId: string | null;
}) {
  const { data, error, isPending, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useInfiniteQuery(conversationsQuery(workspaceId, agentId));
  const conversations = data?.pages.flatMap((page) => page.conversations) ?? [];
  return (
    <nav aria-label="Your conversations">
      <Collapsible defaultOpen render={<SidebarGroup className="py-1" />}>
        <SidebarGroupLabel
          render={<CollapsibleTrigger />}
          className="group/label w-full cursor-pointer gap-1 hover:text-sidebar-foreground"
        >
          Recent
          <ChevronRight
            aria-hidden
            className="size-3.5! transition-transform group-data-panel-open/label:rotate-90"
          />
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarMenu>
            {isPending ? <SidebarMenuSkeleton /> : null}
            {data && conversations.length === 0 ? (
              <li className="px-2 py-1 text-sm text-sidebar-foreground/60">
                {agentId === null ? "No questions yet" : "No threads yet"}
              </li>
            ) : null}
            {conversations.map((conversation) => (
              <Row
                key={conversation.id}
                to={conversationPath(workspaceId, agentId, conversation.id)}
                conversation={conversation}
              />
            ))}
          </SidebarMenu>
          {hasNextPage ? (
            <PendingButton
              icon={ChevronDown}
              variant="ghost"
              size="sm"
              pending={isFetchingNextPage}
              onClick={() => void fetchNextPage()}
            >
              Show more
            </PendingButton>
          ) : null}
          {error ? <ErrorText>{explain(error)}</ErrorText> : null}
        </CollapsibleContent>
      </Collapsible>
    </nav>
  );
}

function Row({
  to,
  conversation: { question, status, at },
}: {
  to: string;
  conversation: List["conversations"][number];
}) {
  const isActive = useMatch(to) !== null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={isActive}
        render={
          <Link
            to={to}
            title={`${question} · ${formatAgo(at)}`}
            aria-current={isActive ? "page" : undefined}
          />
        }
      >
        <span className="flex-1 truncate">{question}</span>
        {isUnderWay(status) ? <Spinner role="img" aria-label="Working" /> : null}
        {status === "paused" ? <CirclePause role="img" aria-label="Paused" /> : null}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
