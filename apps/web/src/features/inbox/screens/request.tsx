import type { InboxRequest } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareText } from "lucide-react";
import { useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton } from "@/components/common/buttons";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { conversationPath } from "@/features/chat/model/address";
import { ComputerSpace } from "@/features/computers/parts/computer-space";
import { useLatestInbox } from "@/features/inbox/api/queries";
import { EntryScreen } from "@/features/inbox/components/entry";
import { EntryActions } from "@/features/inbox/components/entry-actions";
import { useNextEntry } from "@/features/inbox/hooks/use-next-entry";
import { describeDecision, requestPath } from "@/features/inbox/model/inbox";
import { inboxRequestQuery } from "@/features/requests/api/queries";
import { deviceAwaited, placeOf } from "@/features/requests/model/requests";
import { RequestCard } from "@/features/requests/parts/request-card";
import { threadQuery } from "@/features/threads/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Mounts again for each entry, so that its title gets the focus. */
export function RequestScreen() {
  const { requestId = "" } = useParams();
  return <Request key={requestId} requestId={requestId} />;
}

function Request({ requestId }: { requestId: string }) {
  const { workspace } = useShell();
  const latest = useLatestInbox(workspace.id);
  const query = useQuery({
    ...inboxRequestQuery(workspace.id, requestId),
    initialData: () => latest().waiting.find(({ card }) => card.id === requestId),
    initialDataUpdatedAt: 0,
  });
  return (
    <LoadedScreen query={query}>{(request) => <RequestEntry request={request} />}</LoadedScreen>
  );
}

function RequestEntry({ request: { card, thread, isOrigin } }: { request: InboxRequest }) {
  const { workspace } = useShell();
  const latest = useLatestInbox(workspace.id);
  const { next, goOn } = useNextEntry(requestPath(workspace.id, card.id));
  const { data: at } = useQuery(threadQuery(workspace.id, thread.id));
  const path = conversationPath(workspace.id, thread.agentId, thread.id);
  const entry = (
    <EntryScreen
      title={card.title}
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
          toast(describeDecision(decided, latest().waiting.length));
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
    </EntryScreen>
  );
  return card.kind === "takeover" ? (
    <ComputerSpace>
      <div className="flex h-full flex-col">{entry}</div>
    </ComputerSpace>
  ) : (
    entry
  );
}
