import { NEWS_LIMIT } from "@company/shared";
import type { Inbox, InboxRequest, Me, Workspace } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import { Link, useMatch } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { PanelGroup } from "@/components/common/panel-nav";
import { Button } from "@/components/ui/button";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { inboxQuery } from "@/features/inbox/api/queries";
import { turnOff, turnOn, useNotifyState } from "@/features/inbox/hooks/notifications";
import { newsIn, pathOfNews, requestPath, rowOf } from "@/features/inbox/model/inbox";
import type { News } from "@/features/inbox/model/inbox";
import { AuthorFace } from "@/features/people/parts/author";
import { explain } from "@/lib/api/explain";
import { formatAgo } from "@/lib/format/time";

const hasMore = ({ news, routines, issues, sales }: Inbox) =>
  [news, routines, issues, sales].some(({ length }) => length === NEWS_LIMIT);

/** Everything in the inbox of this person. The open entry stands beside it. */
export function InboxPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data, error, isPending } = useQuery(inboxQuery(workspace.id));
  const news = data ? newsIn(data) : [];
  return (
    <>
      <SidebarContent>
        {isPending ? (
          <SidebarGroup className="py-1">
            <SidebarMenuSkeleton />
          </SidebarGroup>
        ) : null}
        {error && !data ? (
          <div className="px-2">
            <ErrorText>{explain(error)}</ErrorText>
          </div>
        ) : null}
        {data && data.waiting.length + news.length === 0 ? (
          <p className="px-4 text-sm text-muted-foreground">Nothing new.</p>
        ) : null}
        {data && data.waiting.length > 0 ? (
          <PanelGroup title="Waiting for you" aria-label="Waiting for you">
            {data.waiting.map((request) => (
              <WaitingRow key={request.card.id} workspaceId={workspace.id} request={request} />
            ))}
          </PanelGroup>
        ) : null}
        {data && news.length > 0 ? (
          <PanelGroup title="News" aria-label="News">
            {news.map((it) => (
              <NewsRow key={pathOfNews(workspace.id, it)} workspace={workspace} news={it} />
            ))}
            {hasMore(data) ? (
              <li className="px-2 py-1 text-xs text-sidebar-foreground/60">
                These are the newest. Older news follow once you have read some.
              </li>
            ) : null}
          </PanelGroup>
        ) : null}
      </SidebarContent>
      <Notifications userId={me.user.id} />
    </>
  );
}

function WaitingRow({
  workspaceId,
  request: { card, thread },
}: {
  workspaceId: string;
  request: InboxRequest;
}) {
  return (
    <Row
      to={requestPath(workspaceId, card.id)}
      by={card.agent}
      title={card.title}
      about={`${card.agent.name} · ${thread.name}`}
      at={card.since}
    />
  );
}

function NewsRow({ workspace, news }: { workspace: Workspace; news: News }) {
  const row = rowOf(news, workspace.issuePrefix);
  return row ? <Row to={pathOfNews(workspace.id, news)} {...row} /> : null;
}

function Row({
  to,
  by,
  title,
  about,
  at,
}: {
  to: string;
  by: { name: string; face: string | null };
  title: string;
  about: string;
  at: string;
}) {
  const isActive = useMatch(to) !== null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        isActive={isActive}
        render={
          <Link
            to={to}
            title={`${title} · ${about}`}
            aria-current={isActive ? "page" : undefined}
          />
        }
      >
        <AuthorFace by={by} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{title}</span>
          <span className="flex gap-2 text-xs text-sidebar-foreground/60">
            <span className="min-w-0 flex-1 truncate">{about}</span>
            <span className="shrink-0">{formatAgo(at)}</span>
          </span>
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

const notifyText = {
  on: "New requests notify you while Runhall is open.",
  off: "Hear about new requests while Runhall is open.",
  blocked: "Your browser blocks notifications from Runhall. You can allow them in its settings.",
  unsupported: "This browser cannot show notifications from Runhall.",
};

function Notifications({ userId }: { userId: string }) {
  const state = useNotifyState(userId);
  return (
    <SidebarFooter className="gap-2 border-t p-4 text-xs text-muted-foreground">
      <p>{notifyText[state]}</p>
      {state === "off" ? (
        <Button variant="outline" size="sm" onClick={() => void turnOn(userId)}>
          <Bell aria-hidden data-icon="inline-start" />
          Notify me
        </Button>
      ) : null}
      {state === "on" ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            turnOff(userId);
          }}
        >
          <BellOff aria-hidden data-icon="inline-start" />
          Stop notifying me
        </Button>
      ) : null}
    </SidebarFooter>
  );
}
