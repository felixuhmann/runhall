import type { IssueNewsItem, SalesNewsItem, Inbox as Entries } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { EmptyState, ErrorText } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { Markdown } from "@/features/editor/parts/markdown";
import type { NewsTarget } from "@/features/inbox/api/mark-seen";
import { useReadNews } from "@/features/inbox/api/mutations";
import { inboxQuery } from "@/features/inbox/api/queries";
import { NextEntry } from "@/features/inbox/components/entry-actions";
import { useNext, nothing } from "@/features/inbox/hooks/use-next-entry";
import { describeNewsItem, inboxPath } from "@/features/inbox/model/inbox";
import { AuthorFace } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { formatAgo } from "@/lib/format/time";

/** What others did about one thing, with the way there. `items` are absent once they are read. */
export function NewsOf({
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
  const read = useReadNews(workspace.id);
  return (
    <Screen
      title={title ?? "News"}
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
                  { target, through },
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
