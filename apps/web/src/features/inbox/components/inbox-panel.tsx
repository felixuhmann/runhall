import { NEWS_LIMIT, issueKey } from "@company/shared";
import type {
  Inbox,
  InboxNews,
  InboxRequest,
  IssueNews,
  Me,
  RoutineNews,
  SalesNews,
  Workspace,
} from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Bell, BellOff } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useMatch } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { inboxQuery } from "@/features/inbox/api/queries";
import { turnOff, turnOn, useNotifyState } from "@/features/inbox/hooks/notifications";
import {
  describeNewsItem,
  describeItem,
  issueNewsPath,
  newsIn,
  newsPath,
  requestPath,
  routineNewsPath,
  salesNewsPath,
} from "@/features/inbox/model/inbox";
import { AuthorFace } from "@/features/people/parts/author";
import { AgentFace } from "@/features/people/parts/names";
import { describeTrouble } from "@/features/routines/model/routines";
import { explain } from "@/lib/api/explain";
import { formatAgo } from "@/lib/format/time";

const hasMore = ({ news, routines, issues, sales }: Inbox) =>
  [news, routines, issues, sales].some(({ length }) => length === NEWS_LIMIT);

/** Everything in the inbox of this person. The open entry stands beside it. */
export function InboxPanel({ me, workspace }: { me: Me; workspace: Workspace }) {
  const { data, error, isPending } = useQuery(inboxQuery(workspace.id));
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
        {data && data.waiting.length + newsIn(data).length === 0 ? (
          <p className="px-4 text-sm text-muted-foreground">Nothing new.</p>
        ) : null}
        {data && data.waiting.length > 0 ? (
          <Group label="Waiting for you">
            {data.waiting.map((request) => (
              <WaitingRow key={request.card.id} workspaceId={workspace.id} request={request} />
            ))}
          </Group>
        ) : null}
        {data && newsIn(data).length > 0 ? (
          <Group label="News">
            {newsIn(data).map((news) =>
              news.kind === "thread" ? (
                <NewsRow key={news.thread.id} workspaceId={workspace.id} news={news} />
              ) : news.kind === "routine" ? (
                <RoutineRow key={news.routine.id} workspaceId={workspace.id} news={news} />
              ) : news.kind === "issue" ? (
                <IssueRow key={news.issue.id} workspace={workspace} news={news} />
              ) : (
                <SalesRow key={news.about.id} workspaceId={workspace.id} news={news} />
              ),
            )}
            {hasMore(data) ? (
              <li className="px-2 py-1 text-xs text-sidebar-foreground/60">
                These are the newest. Older news follow once you have read some.
              </li>
            ) : null}
          </Group>
        ) : null}
      </SidebarContent>
      <Notifications userId={me.user.id} />
    </>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup className="py-1">
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu aria-label={label}>{children}</SidebarMenu>
    </SidebarGroup>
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
      face={<AgentFace face={card.agent.face} />}
      title={card.title}
      about={`${card.agent.name} · ${thread.name}`}
      at={card.since}
    />
  );
}

function NewsRow({
  workspaceId,
  news: { thread, items },
}: {
  workspaceId: string;
  news: InboxNews;
}) {
  const [latest] = items;
  if (!latest) {
    return null;
  }
  return (
    <Row
      to={newsPath(workspaceId, thread.id)}
      face={<AgentFace face={latest.agent.face} />}
      title={describeItem(latest)}
      about={`${latest.agent.name} · ${thread.name}`}
      at={latest.at}
    />
  );
}

function RoutineRow({
  workspaceId,
  news: { routine, agent, items },
}: {
  workspaceId: string;
  news: RoutineNews;
}) {
  const [latest] = items;
  if (!latest) {
    return null;
  }
  return (
    <Row
      to={routineNewsPath(workspaceId, routine.id)}
      face={<AgentFace face={agent.face} />}
      title={describeTrouble(latest).line}
      about={`${agent.name} · ${routine.name}`}
      at={latest.at}
    />
  );
}

function IssueRow({
  workspace,
  news: { issue, items },
}: {
  workspace: Workspace;
  news: IssueNews;
}) {
  const [latest] = items;
  if (!latest) {
    return null;
  }
  return (
    <Row
      to={issueNewsPath(workspace.id, issue.number)}
      face={<AuthorFace by={latest.by} />}
      title={describeNewsItem(latest)}
      about={`${issueKey(workspace.issuePrefix, issue.number)} · ${issue.title}`}
      at={latest.at}
    />
  );
}

function SalesRow({
  workspaceId,
  news: { about, items },
}: {
  workspaceId: string;
  news: SalesNews;
}) {
  const [latest] = items;
  if (!latest) {
    return null;
  }
  return (
    <Row
      to={salesNewsPath(workspaceId, about)}
      face={<AuthorFace by={latest.by} />}
      title={describeNewsItem(latest)}
      about={about.name}
      at={latest.at}
    />
  );
}

function Row({
  to,
  face,
  title,
  about,
  at,
}: {
  to: string;
  face: ReactNode;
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
        {face}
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
