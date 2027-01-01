import type { IssueNewsItem, SalesNewsItem } from "@company/shared";
import type { ReactNode } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Markdown } from "@/features/editor/parts/markdown";
import type { NewsTarget } from "@/features/inbox/api/mark-seen";
import { useReadNews } from "@/features/inbox/api/mutations";
import {
  EntryScreen,
  NewsButtons,
  NewsItem,
  NewsList,
  NothingNew,
} from "@/features/inbox/components/entry";
import { NextEntry } from "@/features/inbox/components/entry-actions";
import { useNextEntry } from "@/features/inbox/hooks/use-next-entry";
import { describeNewsItem } from "@/features/inbox/model/inbox";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatAgo } from "@/lib/format/time";

/** What others did about one thing, with the way there. `items` are absent once they are read. */
export function WorkNews({
  path,
  title,
  items,
  target,
  gone,
  children,
}: {
  path: string;
  title: string | undefined;
  items: Array<IssueNewsItem | SalesNewsItem> | undefined;
  target: NewsTarget | undefined;
  gone: string;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  const { next, goOnIfGone } = useNextEntry(path);
  const read = useReadNews(workspace.id);
  return (
    <EntryScreen title={title} actions={<NextEntry next={next} />}>
      {items && target ? (
        <>
          <NewsList>
            {items.map((item) => (
              <WorkItem key={item.position} item={item} />
            ))}
          </NewsList>
          <NewsButtons
            isReading={read.isPending}
            onRead={() => {
              const through = Math.max(...items.map(({ position }) => position));
              read.mutate({ target, through }, { onSuccess: goOnIfGone });
            }}
          >
            {children}
          </NewsButtons>
        </>
      ) : (
        <NothingNew>{gone}</NothingNew>
      )}
      {read.error ? <ErrorText>{explain(read.error)}</ErrorText> : null}
    </EntryScreen>
  );
}

function WorkItem({ item }: { item: IssueNewsItem | SalesNewsItem }) {
  const { workspace } = useShell();
  return (
    <NewsItem by={item.by}>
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
    </NewsItem>
  );
}
