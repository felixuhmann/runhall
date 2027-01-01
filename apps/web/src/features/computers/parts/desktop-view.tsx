import type { RequestCard } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { use, useRef } from "react";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { PanelEdge } from "@/components/common/panel-edge";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { useSetDriver } from "@/features/computers/api/mutations";
import { desktopQuery } from "@/features/computers/api/queries";
import { isWatched } from "@/features/computers/model/desktop";
import { ComputerContext } from "@/features/computers/parts/computer-context";
import type { View } from "@/features/computers/parts/computer-context";
import { DesktopHeader } from "@/features/computers/parts/desktop-header";
import { DesktopScreen } from "@/features/computers/parts/desktop-screen";
import { useFullScreen } from "@/features/computers/parts/use-full-screen";
import { Wake } from "@/features/computers/parts/wake";
import { WaitingRequests } from "@/features/requests/parts/waiting-requests";
import { useCover } from "@/hooks/use-cover";
import type { Panel } from "@/hooks/use-panel";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/**
 * Beside the chat, or over the whole window. Its size changes only by style, because the picture
 * would lose its connection, and with it control, if it moved to another place in the page.
 */
export function DesktopView({
  agent,
  conversationId,
  reason,
  panel,
  close,
}: View & {
  panel: Panel;
  close: () => void;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const context = use(ComputerContext);
  const thread = use(TaskContext)?.conversation;
  const { hasRoom } = panel;
  const aside = useRef<HTMLElement>(null);
  /** Where the keyboard goes from the picture: Hand back, or Done while recording. */
  const handBack = useRef<HTMLButtonElement>(null);
  const query = useQuery({
    ...desktopQuery(workspaceId, conversationId),
    refetchInterval: ({ state: { data } }) =>
      data?.state === "awake" && data.recording ? 1000 : 2000,
  });
  const change = useSetDriver(workspaceId, conversationId, (shown) => {
    if (shown.state === "awake" && shown.driver?.isYou) {
      context?.setWatched(agent.id);
    }
  });
  const desktop = query.data?.state === "awake" ? query.data : null;
  const driver = desktop?.driver;
  const control = driver?.isYou === true;
  const isWatching = desktop !== null && !driver && isWatched(desktop, agent.id, context?.watched);
  const size = useFullScreen(control);
  const isCovering = size.isFull || !hasRoom;
  useCover(aside, isCovering);
  const leave = hasRoom ? size.toggle : close;
  const requests = thread?.requests.filter(({ state }) => state === "open") ?? [];
  const isHere = (card: RequestCard) =>
    card.kind === "takeover" && card.conversationId === conversationId;
  const waiting = requests.find((card) => isHere(card) && (!reason || card.title === reason));
  const title = agent.name + "’s computer";
  return (
    <aside
      ref={aside}
      aria-label={title}
      tabIndex={-1}
      data-covering={isCovering || undefined}
      style={{ width: isCovering ? undefined : panel.width }}
      className="relative flex shrink-0 flex-col border-l bg-background text-sm wrap-anywhere outline-none data-covering:fixed data-covering:inset-0 data-covering:z-50 data-covering:border-0"
      onKeyDown={(event) => {
        if (isCovering && event.key === "Escape") {
          // It must not close what the panel stands in.
          event.stopPropagation();
          if (!control) {
            leave();
          }
        }
      }}
    >
      {isCovering ? null : (
        <PanelEdge label="the computer" side="right" panel={{ ...panel, setIsOpen: close }} />
      )}
      <DesktopHeader
        title={title}
        desktop={desktop}
        isWatching={isWatching}
        change={change}
        handBack={handBack}
        size={hasRoom ? size : null}
        close={close}
      />
      {thread && isCovering ? (
        <div className="px-4 not-empty:pb-3">
          <WaitingRequests
            threadId={thread.id}
            requests={requests.filter((card) => !isHere(card))}
            uncover={leave}
          />
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-3">
        {waiting && !driver ? <p>{waiting.title}</p> : null}
        {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
        <Loaded query={query}>
          {(current) => {
            if (current.state === "asleep") {
              return <Wake agentId={agent.id} />;
            }
            if (current.state !== "awake") {
              return <p>This server has no computers.</p>;
            }
            return (
              <DesktopScreen
                desktop={current}
                conversationId={conversationId}
                agent={agent}
                handBack={handBack}
                isCovering={isCovering}
              />
            );
          }}
        </Loaded>
      </div>
    </aside>
  );
}
