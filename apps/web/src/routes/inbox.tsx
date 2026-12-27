import { SEAT_LIMIT, can, endpoints } from "@company/shared";
import type { InboxItem, InboxNews, InboxRequest, OrganizeInput } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlarmClock,
  ArrowRight,
  Check,
  CirclePause,
  Inbox,
  MessageSquareText,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/buttons";
import { RequestCard } from "@/components/chat/request-card";
import { EmptyState, ErrorText } from "@/components/feedback";
import { AgentFace } from "@/components/names";
import { Screen } from "@/components/screen";
import { ThreadDialog } from "@/components/thread-forms";
import { SnoozeItems } from "@/components/thread-menu";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { call } from "@/lib/api";
import { conversationPath } from "@/lib/ask";
import {
  describeDecision,
  describeItem,
  inboxPath,
  newsPath,
  nextPath,
  requestPath,
} from "@/lib/inbox";
import { explain, formatAgo } from "@/lib/messages";
import { inboxQuery, inboxRequestQuery, threadQuery } from "@/lib/queries";
import { useOrganize } from "@/lib/threads";
import { LoadedScreen, useShell } from "@/routes/shell";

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

function RequestEntry({ request: { card, thread } }: { request: InboxRequest }) {
  const { workspace } = useShell();
  const { data: inbox } = useQuery(inboxQuery(workspace.id));
  const navigate = useNavigate();
  const path = requestPath(workspace.id, card.id);
  return (
    <Screen
      title={card.title}
      workspace={workspace.name}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={<EntryActions path={path} threadId={thread.id} canWait={card.state === "open"} />}
    >
      <ThreadLine thread={thread} />
      <RequestCard
        card={card}
        threadId={thread.id}
        onDecided={(decided) => {
          const others = inbox?.waiting.filter((it) => it.card.id !== card.id) ?? [];
          toast(describeDecision(decided, others.length));
          void navigate(inbox ? nextPath(workspace.id, inbox, path) : inboxPath(workspace.id));
        }}
      />
    </Screen>
  );
}

export function NewsScreen() {
  const { conversationId = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query} workspace={workspace}>
      {({ news }) => (
        <News key={conversationId} news={news.find(({ thread }) => thread.id === conversationId)} />
      )}
    </LoadedScreen>
  );
}

/** Stays while someone reads it, also when a teammate settles the thread meanwhile. */
function News({ news }: { news: InboxNews | undefined }) {
  const { workspace } = useShell();
  const [shown, setShown] = useState(news);
  if (news && news !== shown) {
    setShown(news);
  }
  return shown ? <NewsEntry news={shown} /> : <Navigate to={inboxPath(workspace.id)} replace />;
}

function NewsEntry({ news: { thread, items } }: { news: InboxNews }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { queryKey } = inboxQuery(workspace.id);
  const path = newsPath(workspace.id, thread.id);
  const read = useMutation({
    mutationFn: () =>
      call(endpoints.readThread, { workspaceId: workspace.id, conversationId: thread.id }, null),
    onSuccess: async () => {
      const inbox = client.getQueryData(queryKey);
      await client.invalidateQueries({ queryKey });
      void navigate(inbox ? nextPath(workspace.id, inbox, path) : inboxPath(workspace.id));
    },
  });
  return (
    <Screen
      title={thread.name}
      workspace={workspace.name}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={<EntryActions path={path} threadId={thread.id} canWait />}
    >
      <ul aria-label="What happened" className="grid gap-4">
        {items.map((item, index) => (
          <NewsItem key={index} item={item} />
        ))}
      </ul>
      {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
      <div className="flex flex-wrap gap-2">
        <LinkButton
          icon={MessageSquareText}
          to={conversationPath(workspace.id, thread.agentId, thread.id)}
        >
          Open thread
        </LinkButton>
        <PendingButton
          icon={Check}
          variant="outline"
          pending={read.isPending}
          onClick={() => {
            read.mutate();
          }}
        >
          Mark as read
        </PendingButton>
      </div>
    </Screen>
  );
}

function NewsItem({ item }: { item: InboxItem }) {
  const name = item.agent?.name ?? "Ask";
  return (
    <li className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
      {item.agent ? (
        <AgentFace face={item.agent.face} />
      ) : (
        <CirclePause aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="text-xs text-muted-foreground">
          {item.kind === "paused" ? `${name} is paused` : name} · {formatAgo(item.at)}
        </p>
        <p className="font-medium">{describeItem(item)}</p>
      </div>
    </li>
  );
}

function ThreadLine({ thread }: { thread: InboxRequest["thread"] }) {
  const { workspace } = useShell();
  return (
    <div className="flex items-center gap-3 text-sm">
      <p className="min-w-0 flex-1 truncate text-muted-foreground" title={thread.name}>
        {thread.name}
      </p>
      <LinkButton
        icon={MessageSquareText}
        variant="outline"
        size="sm"
        to={conversationPath(workspace.id, thread.agentId, thread.id)}
      >
        Open thread
      </LinkButton>
    </div>
  );
}

/** Later snoozes the thread for everyone in it, and all its entries go with it. */
function EntryActions({
  path,
  threadId,
  canWait,
}: {
  path: string;
  threadId: string;
  canWait: boolean;
}) {
  const { me, workspace } = useShell();
  const { data: inbox } = useQuery(inboxQuery(workspace.id));
  const { data: thread } = useQuery(threadQuery(workspace.id, threadId));
  const organize = useOrganize(workspace.id);
  const [isPicking, setIsPicking] = useState(false);
  const navigate = useNavigate();
  const next = inbox ? nextPath(workspace.id, inbox, path) : inboxPath(workspace.id);
  const goOn = () => {
    void navigate(inbox ? nextPath(workspace.id, inbox, path, threadId) : inboxPath(workspace.id));
  };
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
      {next === inboxPath(workspace.id) ? null : (
        <LinkButton icon={ArrowRight} variant="outline" size="sm" to={next}>
          Next
        </LinkButton>
      )}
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
