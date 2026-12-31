import type { RequestCard } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Hand, Maximize2, Minimize2, MousePointer2, X } from "lucide-react";
import { use, useRef, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { PanelEdge } from "@/components/common/panel-edge";
import { Button } from "@/components/ui/button";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { useSetDriver } from "@/features/computers/api/mutations";
import { desktopQuery } from "@/features/computers/api/queries";
import { ComputerContext } from "@/features/computers/parts/computer-context";
import type { View } from "@/features/computers/parts/computer-context";
import { DesktopScreen } from "@/features/computers/parts/desktop-screen";
import { Wake } from "@/features/computers/parts/wake";
import { WaitingRequests } from "@/features/requests/parts/waiting-requests";
import { useCover } from "@/hooks/use-cover";
import type { Panel } from "@/hooks/use-panel";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** Whether it fills the window. Someone who takes over needs the room. */
const usualSize = { watching: false, control: true };
const minutesOf = (milliseconds: number) => Math.max(1, Math.ceil(milliseconds / 60_000));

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
  const [isFullWith, setIsFullWith] = useState(usualSize);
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
  const isWatching = desktop && !driver && (!desktop.isPublic || context?.watched === agent.id);
  const mode = control ? "control" : "watching";
  const isFull = isFullWith[mode];
  const isCovering = isFull || !hasRoom;
  useCover(aside, isCovering);
  if (!control && !isFullWith.control) {
    // The next takeover opens in full screen again.
    setIsFullWith({ ...isFullWith, control: usualSize.control });
  }
  const toggleFull = () => {
    setIsFullWith({ ...isFullWith, [mode]: !isFull });
  };
  const leave = hasRoom ? toggleFull : close;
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
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="font-medium">{title}</h2>
          <p className="text-muted-foreground">
            <span role="status">
              {control ? "You have control" : isWatching ? "You are watching" : null}
            </span>
            {control ? `. Goes back in ${minutesOf(driver.remainingMs)} min without input` : null}
          </p>
        </div>
        <div className="flex gap-2">
          {desktop?.canDrive && !desktop.recording && (!driver || control) ? (
            <PendingButton
              ref={handBack}
              size="sm"
              icon={control ? Hand : MousePointer2}
              pending={change.isPending}
              onClick={() => {
                change.mutate(control ? "handBack" : "takeOver");
              }}
            >
              {control ? "Hand back" : "Take over"}
            </PendingButton>
          ) : null}
          {hasRoom && (isFull || control || isWatching) ? (
            <Button size="sm" variant="outline" onClick={toggleFull}>
              {isFull ? (
                <Minimize2 aria-hidden data-icon="inline-start" />
              ) : (
                <Maximize2 aria-hidden data-icon="inline-start" />
              )}
              {isFull ? "Leave full screen" : "Full screen"}
            </Button>
          ) : null}
          <IconButton label="Close computer" onClick={close}>
            <X />
          </IconButton>
        </div>
      </div>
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
          {(current) =>
            current.state === "awake" ? (
              <DesktopScreen
                desktop={current}
                conversationId={conversationId}
                agent={agent}
                handBack={handBack}
                isCovering={isCovering}
              />
            ) : current.state === "asleep" ? (
              <Wake agentId={agent.id} />
            ) : (
              <p>This server has no computers.</p>
            )
          }
        </Loaded>
      </div>
    </aside>
  );
}
