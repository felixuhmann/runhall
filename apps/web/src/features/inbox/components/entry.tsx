import type { PageEdit } from "@company/shared";
import { Check, Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { EmptyState } from "@/components/common/feedback";
import { Screen } from "@/components/common/screen";
import { inboxPath } from "@/features/inbox/model/inbox";
import { AuthorFace } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";

/** One entry of the inbox. Its title is not known any more once its news are gone. */
export function EntryScreen({
  title = "News",
  actions,
  children,
}: {
  title: string | undefined;
  actions: ReactNode;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <Screen
      title={title}
      trail={[{ label: "Inbox", to: inboxPath(workspace.id) }]}
      actions={actions}
    >
      {children}
    </Screen>
  );
}

export const NewsList = ({ children }: { children: ReactNode }) => (
  <ul aria-label="What happened" className="grid gap-4">
    {children}
  </ul>
);

/** One thing that happened, beside the face of who did it. */
export const NewsItem = ({ by, children }: { by: PageEdit["by"]; children: ReactNode }) => (
  <li className="flex items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed">
    <AuthorFace by={by} />
    <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
  </li>
);

/** Where the news lead, and the button that takes them out of the inbox. */
export const NewsButtons = ({
  isReading,
  onRead,
  children,
}: {
  isReading: boolean;
  onRead: () => void;
  children: ReactNode;
}) => (
  <div className="flex flex-wrap gap-2">
    {children}
    <PendingButton icon={Check} variant="outline" pending={isReading} onClick={onRead}>
      Mark as read
    </PendingButton>
  </div>
);

/** Stands in the place of news that are gone, and says why they can be. */
export const NothingNew = ({ children }: { children: string }) => (
  <EmptyState icon={Inbox} title="Nothing new here" body={children} />
);
