import type { InboxItem, Inbox as Entries } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Inbox, MessageSquareText } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { EmptyState, ErrorText } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { conversationPath } from "@/features/chat/model/address";
import { useReadThreadNews } from "@/features/inbox/api/mutations";
import { inboxQuery } from "@/features/inbox/api/queries";
import { EntryActions } from "@/features/inbox/components/entry-actions";
import { useNext, nothing } from "@/features/inbox/hooks/use-next-entry";
import { describeItem, inboxPath, newsPath } from "@/features/inbox/model/inbox";
import { AgentFace } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatAgo } from "@/lib/format/time";

/** Mounts again for each thread, so that its title gets the focus. */
export function NewsScreen() {
  const { conversationId = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query}>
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
  const read = useReadThreadNews(workspace.id, conversationId);
  const news = findIn(inbox);
  const [latest] = news?.items ?? [];
  return (
    <Screen
      title={news?.thread.name ?? "News"}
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
