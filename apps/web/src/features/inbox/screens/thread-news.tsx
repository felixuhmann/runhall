import type { Inbox, InboxItem } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareText } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { conversationPath } from "@/features/chat/model/address";
import { useReadThreadNews } from "@/features/inbox/api/mutations";
import { inboxQuery } from "@/features/inbox/api/queries";
import {
  EntryScreen,
  NewsButtons,
  NewsItem,
  NewsList,
  NothingNew,
} from "@/features/inbox/components/entry";
import { EntryActions } from "@/features/inbox/components/entry-actions";
import { useNextEntry } from "@/features/inbox/hooks/use-next-entry";
import { describeItem, newsPath } from "@/features/inbox/model/inbox";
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

function News({ inbox, conversationId }: { inbox: Inbox; conversationId: string }) {
  const { workspace } = useShell();
  const { next, goOn, goOnIfGone } = useNextEntry(newsPath(workspace.id, conversationId));
  const read = useReadThreadNews(workspace.id, conversationId);
  const news = inbox.news.find(({ thread }) => thread.id === conversationId);
  const [latest] = news?.items ?? [];
  return (
    <EntryScreen
      title={news?.thread.name}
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
          <NewsList>
            {news.items.map((item, index) => (
              <ThreadItem key={index} item={item} />
            ))}
          </NewsList>
          {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
          <NewsButtons
            isReading={read.isPending}
            onRead={() => {
              read.mutate(latest.at, { onSuccess: goOnIfGone });
            }}
          >
            <LinkButton
              icon={MessageSquareText}
              to={conversationPath(workspace.id, news.thread.agentId, conversationId)}
            >
              Open thread
            </LinkButton>
          </NewsButtons>
        </>
      ) : (
        <NothingNew>
          You have read it, a teammate dealt with it, or you can no longer open the thread.
        </NothingNew>
      )}
    </EntryScreen>
  );
}

function ThreadItem({ item }: { item: InboxItem }) {
  const { name } = item.agent;
  return (
    <NewsItem by={item.agent}>
      <p className="text-xs text-muted-foreground">
        {item.kind === "paused" ? `${name} is paused` : name} · {formatAgo(item.at)}
      </p>
      <p className="font-medium">{describeItem(item)}</p>
    </NewsItem>
  );
}
