import { SEAT_LIMIT, can, endpoints, issueKey } from "@company/shared";
import type {
  ActivityTarget,
  Inbox as Entries,
  InboxItem,
  InboxRequest,
  IssueNewsItem,
  OrganizeInput,
  RoutineNews,
  RoutineTrouble,
  SalesNewsItem,
} from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock,
  ArrowRight,
  Check,
  CircleDot,
  Clock,
  Inbox,
  MessageSquareText,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { RequestCard } from "@/features/requests/parts/request-card";
import { ComputerSpace } from "@/features/computers/parts/computer-panel";
import { EmptyState, ErrorText } from "@/components/common/feedback";
import { AuthorFace } from "@/features/people/parts/author";
import { Markdown } from "@/features/editor/parts/markdown";
import { AgentFace } from "@/features/people/parts/names";
import { customerIcon } from "@/features/deals/parts/icons";
import { Screen } from "@/components/common/screen";
import { ThreadDialog } from "@/features/threads/parts/thread-forms";
import { SnoozeItems } from "@/features/threads/parts/thread-menu";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useShell } from "@/hooks/use-shell";
import { onlyMePath } from "@/features/agents/model/agents";
import { call } from "@/lib/api/call";
import { conversationPath } from "@/features/chat/model/conversations";
import { customerPath } from "@/features/customers/model/customers";
import {
  describeDecision,
  describeNewsItem,
  describeItem,
  inboxPath,
  issueNewsPath,
  newsPath,
  nextPath,
  pathsOf,
  requestPath,
  routineNewsPath,
  salesNewsPath,
} from "@/features/inbox/model/inbox";
import { issuePath } from "@/features/issues/model/issues";
import { explain, formatAgo } from "@/lib/messages";
import { inboxQuery, inboxRequestQuery, markNewsSeen, threadQuery } from "@/lib/queries";
import type { NewsTarget } from "@/lib/queries";
import { deviceAwaited, placeOf } from "@/features/requests/model/requests";
import { describeTrouble } from "@/features/routines/model/routines";
import { useOrganize } from "@/features/threads/parts/use-organize";
import { LoadedScreen } from "@/app/shell/shell";

/** Leads to the first entry, so that one after another is done without a list in between. */
export function InboxScreen() {
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(inbox) => {
        const first = nextPath(workspace.id, inbox, inboxPath(workspace.id));
        return first === inboxPath(workspace.id) ? (
          <Screen title="Inbox" workspace={workspace.name}>
            <EmptyState
              icon={Inbox}
              title="You are all caught up"
              body="Nothing needs your attention right now."
            />
          </Screen>
        ) : (
          <Navigate to={first} replace />
        );
      }}
    </LoadedScreen>
  );
}

/** Mounts again for each entry, so that its title gets the focus. */
export function RequestScreen() {
  const { requestId = "" } = useParams();
  return <Request key={requestId} requestId={requestId} />;
}

function Request({ requestId }: { requestId: string }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const query = useQuery({
    ...inboxRequestQuery(workspace.id, requestId),
    initialData: () =>
      client
        .getQueryData(inboxQuery(workspace.id).queryKey)
        ?.waiting.find(({ card }) => card.id === requestId),
    initialDataUpdatedAt: 0,
  });
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(request) => <RequestEntry request={request} />}
    </LoadedScreen>
  );
}

const nothing: Entries = { waiting: [], news: [], routines: [], issues: [], sales: [] };

/** Leads from the entry at `path` to the one after it, also when a teammate was faster with either. */
function useNext(path: string) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const query = inboxQuery(workspace.id);
  const { data: inbox = nothing } = useQuery(query);
  const [saved, setSaved] = useState(inbox);
  if (inbox !== saved && pathsOf(workspace.id, inbox).includes(path)) {
    setSaved(inbox);
  }
  const nextIn = (current: Entries) =>
    nextPath(workspace.id, current, path, pathsOf(workspace.id, saved));
  return {
    next: nextIn(inbox),
    /** For after a change that has reloaded the inbox. */
    goOn: () => {
      void navigate(nextIn(client.getQueryData(query.queryKey) ?? nothing));
    },
  };
}

function RequestEntry({ request: { card, thread, isOrigin } }: { request: InboxRequest }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { next, goOn } = useNext(requestPath(workspace.id, card.id));
  const { data: at } = useQuery(threadQuery(workspace.id, thread.id));
  const path = conversationPath(workspace.id, thread.agentId, thread.id);
  const entry = (
    <Screen
      title={card.title}
      workspace={workspace.name}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={
        <EntryActions
          next={next}
          goOn={goOn}
          threadId={thread.id}
          canWait={isOrigin && card.state === "open"}
        />
      }
    >
      <p className="truncate text-sm text-muted-foreground" title={thread.name}>
        {thread.name}
      </p>
      <RequestCard
        card={card}
        threadId={thread.id}
        waitsFor={
          at && card.conversationId === at.id ? deviceAwaited(at.waitsForDevice, at.device) : null
        }
        onDecided={(decided) => {
          const inbox = client.getQueryData(inboxQuery(workspace.id).queryKey);
          toast(describeDecision(decided, inbox?.waiting.length ?? 0));
          goOn();
        }}
      />
      <div>
        <LinkButton
          icon={MessageSquareText}
          variant="outline"
          to={`${path}#${placeOf(thread.id, card.id)}`}
        >
          Open thread
        </LinkButton>
      </div>
    </Screen>
  );
  return card.kind === "takeover" ? (
    <ComputerSpace>
      <div className="flex h-full flex-col">{entry}</div>
    </ComputerSpace>
  ) : (
    entry
  );
}

/** Mounts again for each thread, so that its title gets the focus. */
export function NewsScreen() {
  const { conversationId = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(inbox) => <News key={conversationId} inbox={inbox} conversationId={conversationId} />}
    </LoadedScreen>
  );
}

function News({ inbox, conversationId }: { inbox: Entries; conversationId: string }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { queryKey } = inboxQuery(workspace.id);
  const { next, goOn } = useNext(newsPath(workspace.id, conversationId));
  const findIn = ({ news }: Entries) => news.find(({ thread }) => thread.id === conversationId);
  const read = useMutation({
    mutationFn: (through: string) =>
      call(endpoints.readThread, { workspaceId: workspace.id, conversationId }, { through }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const news = findIn(inbox);
  const [latest] = news?.items ?? [];
  return (
    <Screen
      title={news?.thread.name ?? "News"}
      workspace={workspace.name}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={
        <EntryActions
          next={next}
          goOn={goOn}
          threadId={conversationId}
          canWait={news !== undefined}
        />
      }
    >
      {news && latest ? (
        <>
          <ul aria-label="What happened" className="grid gap-4">
            {news.items.map((item, index) => (
              <NewsItem key={index} item={item} />
            ))}
          </ul>
          {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
          <div className="flex flex-wrap gap-2">
            <LinkButton
              icon={MessageSquareText}
              to={conversationPath(workspace.id, news.thread.agentId, conversationId)}
            >
              Open thread
            </LinkButton>
            <PendingButton
              icon={Check}
              variant="outline"
              pending={read.isPending}
              onClick={() => {
                read.mutate(latest.at, {
                  onSuccess: () => {
                    // Something can have happened since.
                    if (!findIn(client.getQueryData(queryKey) ?? nothing)) {
                      goOn();
                    }
                  },
                });
              }}
            >
              Mark as read
            </PendingButton>
          </div>
        </>
      ) : (
        <EmptyState
          icon={Inbox}
          title="Nothing new here"
          body="You have read it, a teammate dealt with it, or you can no longer open the thread."
        />
      )}
    </Screen>
  );
}

function NewsItem({ item }: { item: InboxItem }) {
  const { name, face } = item.agent;
  return (
    <li className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
      <AgentFace face={face} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="text-xs text-muted-foreground">
          {item.kind === "paused" ? `${name} is paused` : name} · {formatAgo(item.at)}
        </p>
        <p className="font-medium">{describeItem(item)}</p>
      </div>
    </li>
  );
}

/** Mounts again for each routine, so that its title gets the focus. */
export function RoutineNewsScreen() {
  const { routineId = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(inbox) => <NewsOfRoutine key={routineId} inbox={inbox} routineId={routineId} />}
    </LoadedScreen>
  );
}

function NewsOfRoutine({ inbox, routineId }: { inbox: Entries; routineId: string }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { queryKey } = inboxQuery(workspace.id);
  const { next, goOn } = useNext(routineNewsPath(workspace.id, routineId));
  const findIn = ({ routines }: Entries) =>
    routines.find(({ routine }) => routine.id === routineId);
  const read = useMutation({
    mutationFn: (through: string) =>
      call(endpoints.readRoutineNews, { workspaceId: workspace.id, routineId }, { through }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const news = findIn(inbox);
  const [latest] = news?.items ?? [];
  const thread = news?.items.flatMap((item) =>
    "conversationId" in item && item.conversationId ? [item.conversationId] : [],
  )[0];
  return (
    <Screen
      title={news?.routine.name ?? "News"}
      workspace={workspace.name}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={<NextEntry next={next} />}
    >
      {news && latest ? (
        <>
          <ul aria-label="What happened" className="grid gap-4">
            {news.items.map((item) => (
              <TroubleItem key={item.kind} item={item} agent={news.agent} />
            ))}
          </ul>
          {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
          <div className="flex flex-wrap gap-2">
            <LinkButton
              icon={Clock}
              to={`${onlyMePath(workspace.id, news.agent.id)}&routine=${routineId}`}
            >
              Open routine
            </LinkButton>
            {thread ? (
              <LinkButton
                icon={MessageSquareText}
                variant="outline"
                to={conversationPath(workspace.id, news.agent.id, thread)}
              >
                Open thread
              </LinkButton>
            ) : null}
            <PendingButton
              icon={Check}
              variant="outline"
              pending={read.isPending}
              onClick={() => {
                read.mutate(latest.at, {
                  onSuccess: () => {
                    // Something can have happened since.
                    if (!findIn(client.getQueryData(queryKey) ?? nothing)) {
                      goOn();
                    }
                  },
                });
              }}
            >
              Mark as read
            </PendingButton>
          </div>
        </>
      ) : (
        <EmptyState
          icon={Inbox}
          title="Nothing new here"
          body="You have read it, the routine works again, or it was deleted."
        />
      )}
    </Screen>
  );
}

function TroubleItem({ item, agent }: { item: RoutineTrouble; agent: RoutineNews["agent"] }) {
  const { line, why } = describeTrouble(item);
  return (
    <li className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
      <AgentFace face={agent.face} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="text-xs text-muted-foreground">
          {agent.name} · {formatAgo(item.at)}
        </p>
        <p className="font-medium">{line}</p>
        <p className="whitespace-pre-wrap text-muted-foreground">{why}</p>
      </div>
    </li>
  );
}

/** Mounts again for each issue, so that its title gets the focus. */
export function IssueNewsScreen() {
  const { number = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(inbox) => <NewsOfIssue key={number} inbox={inbox} number={Number(number)} />}
    </LoadedScreen>
  );
}

function NewsOfIssue({ inbox, number }: { inbox: Entries; number: number }) {
  const { workspace } = useShell();
  const findIn = ({ issues }: Entries) => issues.find(({ issue }) => issue.number === number);
  const news = findIn(inbox);
  return (
    <NewsOf
      path={issueNewsPath(workspace.id, number)}
      title={news && `${issueKey(workspace.issuePrefix, number)} ${news.issue.title}`}
      items={news?.items}
      target={news && { kind: "issue", id: news.issue.id, number }}
      isIn={(entries) => findIn(entries) !== undefined}
      gone="You have read it, or the issue is in Trash."
    >
      <LinkButton icon={CircleDot} to={issuePath(workspace.id, number)}>
        Open issue
      </LinkButton>
    </NewsOf>
  );
}

/** Mounts again for each company and deal, so that its title gets the focus. */
export function SalesNewsScreen({ kind }: { kind: ActivityTarget["kind"] }) {
  const { id = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {(inbox) => <NewsOfSales key={id} inbox={inbox} target={{ kind, id }} />}
    </LoadedScreen>
  );
}

function NewsOfSales({ inbox, target }: { inbox: Entries; target: ActivityTarget }) {
  const { workspace } = useShell();
  const findIn = ({ sales }: Entries) => sales.find(({ about }) => about.id === target.id);
  const news = findIn(inbox);
  return (
    <NewsOf
      path={salesNewsPath(workspace.id, target)}
      title={news?.about.name}
      items={news?.items}
      target={target}
      isIn={(entries) => findIn(entries) !== undefined}
      gone={`You have read it, or the ${target.kind} is in Trash.`}
    >
      <LinkButton icon={customerIcon[target.kind]} to={customerPath(workspace.id, target)}>
        Open {target.kind}
      </LinkButton>
    </NewsOf>
  );
}

/** What others did about one thing, with the way there. `items` are absent once they are read. */
function NewsOf({
  path,
  title,
  items,
  target,
  isIn,
  gone,
  children,
}: {
  path: string;
  title: string | undefined;
  items: Array<IssueNewsItem | SalesNewsItem> | undefined;
  target: NewsTarget | undefined;
  /** Whether an inbox still has news of it. */
  isIn: (inbox: Entries) => boolean;
  gone: string;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { next, goOn } = useNext(path);
  const read = useMutation({
    mutationFn: ({ seen, through }: { seen: NewsTarget; through: number }) =>
      markNewsSeen(client, workspace.id, seen, through),
  });
  return (
    <Screen
      title={title ?? "News"}
      workspace={workspace.name}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={<NextEntry next={next} />}
    >
      {items && target ? (
        <>
          <ul aria-label="What happened" className="grid gap-4">
            {items.map((item) => (
              <WorkItem key={item.position} item={item} />
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {children}
            <PendingButton
              icon={Check}
              variant="outline"
              pending={read.isPending}
              onClick={() => {
                const through = Math.max(...items.map(({ position }) => position));
                read.mutate(
                  { seen: target, through },
                  {
                    onSuccess: () => {
                      // Something can have happened since.
                      const inbox = client.getQueryData(inboxQuery(workspace.id).queryKey);
                      if (!isIn(inbox ?? nothing)) {
                        goOn();
                      }
                    },
                  },
                );
              }}
            >
              Mark as read
            </PendingButton>
          </div>
        </>
      ) : (
        <EmptyState icon={Inbox} title="Nothing new here" body={gone} />
      )}
      {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
    </Screen>
  );
}

function WorkItem({ item }: { item: IssueNewsItem | SalesNewsItem }) {
  const { workspace } = useShell();
  return (
    <li className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
      <AuthorFace by={item.by} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p>
          <span className="font-medium">{describeNewsItem(item)}</span>{" "}
          <span className="text-xs text-muted-foreground">· {formatAgo(item.at)}</span>
        </p>
        {item.kind === "comment" ? (
          // A few lines, and all of it once the keyboard reaches a link, which could be a hidden one.
          <div className="line-clamp-6 max-h-44 mask-b-from-38 mask-b-to-44 has-focus-visible:line-clamp-none has-focus-visible:max-h-none has-focus-visible:mask-none">
            <Markdown workspaceId={workspace.id} text={item.text} />
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** Later snoozes the thread for everyone in it, and all its entries go with it. */
function EntryActions({
  next,
  goOn,
  threadId,
  canWait,
}: ReturnType<typeof useNext> & { threadId: string; canWait: boolean }) {
  const { me, workspace } = useShell();
  const { data: thread } = useQuery(threadQuery(workspace.id, threadId));
  const organize = useOrganize(workspace.id);
  const [isPicking, setIsPicking] = useState(false);
  const snooze = (until: Date) => {
    if (thread) {
      const change: OrganizeInput = {
        action: "snooze",
        until: until.toISOString(),
        base: thread.revision,
      };
      organize.mutate({ thread, change }, { onSuccess: goOn });
    }
  };
  return (
    <>
      {canWait ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                disabled={!thread || organize.isPending}
                focusableWhenDisabled
              />
            }
          >
            <AlarmClock aria-hidden data-icon="inline-start" />
            Later
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <SnoozeItems
              onChoose={snooze}
              onOther={() => {
                setIsPicking(true);
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <NextEntry next={next} />
      {isPicking && thread ? (
        <ThreadDialog
          workspaceId={workspace.id}
          userId={me.user.id}
          form="snooze"
          thread={thread}
          onClose={() => {
            setIsPicking(false);
          }}
          onSaved={goOn}
          finalFocus={() => null}
        />
      ) : null}
    </>
  );
}

function NextEntry({ next }: Pick<ReturnType<typeof useNext>, "next">) {
  const { workspace } = useShell();
  return next === inboxPath(workspace.id) ? null : (
    <LinkButton icon={ArrowRight} variant="outline" size="sm" to={next}>
      Next
    </LinkButton>
  );
}

export function Welcome() {
  const { workspace } = useShell();
  if (!can(workspace.role, "people.manage")) {
    return <Navigate to={`/w/${workspace.id}/inbox`} replace />;
  }
  return (
    <Screen title={`Welcome to ${workspace.name}`} workspace={workspace.name}>
      <EmptyState
        icon={Users}
        title="Your workspace is ready"
        body={`Invite the people you work with. Up to ${SEAT_LIMIT - 1} can join you.`}
      >
        <div className="flex flex-wrap justify-center gap-2">
          <LinkButton icon={UserPlus} to={`/w/${workspace.id}/settings/members?invite=true`}>
            Invite people
          </LinkButton>
          <LinkButton icon={ArrowRight} to={`/w/${workspace.id}/inbox`} variant="outline">
            Skip for now
          </LinkButton>
        </div>
      </EmptyState>
    </Screen>
  );
}
