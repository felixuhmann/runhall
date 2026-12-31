import type { Desktop, RequestCard } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Hand,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer2,
  Power,
  TriangleAlert,
  X,
} from "lucide-react";
import { lazy, Suspense, use, useRef, useState } from "react";
import type { RefObject } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { EmptyState, ErrorText, Loaded } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { PanelEdge } from "@/components/common/panel-edge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { agentComputerPath } from "@/features/agents/model/address";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { useSetDriver, useWakeComputer } from "@/features/computers/api/mutations";
import { computerQuery, desktopQuery } from "@/features/computers/api/queries";
import { wakeProblems } from "@/features/computers/model/wording";
import { WaitingRequests } from "@/features/requests/parts/waiting-requests";
import { useCover } from "@/hooks/use-cover";
import type { Panel } from "@/hooks/use-panel";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import type { View, Place } from "./computer-context.ts";
import { ComputerContext } from "./computer-context.ts";
import { Teach } from "./teaching.tsx";

export const Picture = lazy(() => import("./live-desktop.tsx"));

export type Awake = Extract<Desktop, { state: "awake" }>;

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
              <Screen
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

function Wake({ agentId }: { agentId: string }) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const { data } = useQuery({ ...computerQuery(workspaceId, agentId), refetchInterval: 1000 });
  const wake = useWakeComputer(workspaceId, agentId);
  if (data?.state === "lost") {
    return (
      <p>
        Its files are missing. Open{" "}
        <Link className="underline" to={agentComputerPath(workspaceId, agentId)}>
          computer settings
        </Link>{" "}
        to start again.
      </p>
    );
  }
  const waking = data?.state === "waking";
  return (
    <>
      <p>
        {data && (data.state === "asleep" || data.state === "waking") && data.problem
          ? wakeProblems[data.problem]
          : waking
            ? "Waking up…"
            : "The computer is asleep."}
      </p>
      <div>
        <PendingButton
          icon={Power}
          pending={wake.isPending || waking}
          onClick={() => wake.mutate()}
        >
          Wake up
        </PendingButton>
      </div>
      {wake.error ? <ErrorText>{explain(wake.error)}</ErrorText> : null}
    </>
  );
}

function Screen({
  agent,
  conversationId,
  desktop: { driver, canDrive, isPublic, recording },
  handBack,
  isCovering,
}: Place & {
  desktop: Awake;
  isCovering: boolean;
  handBack: RefObject<HTMLButtonElement | null>;
}) {
  const context = use(ComputerContext);
  const control = driver?.isYou === true;
  const teach = (
    <Teach
      agentId={agent.id}
      conversationId={conversationId}
      recording={recording}
      canStart={canDrive && (!driver || control)}
      done={handBack}
    />
  );
  if (driver && !control) {
    return (
      <>
        {teach}
        <EmptyState
          icon={Lock}
          title={driver.name + " is using this computer"}
          body="The screen is private until they hand it back."
        />
      </>
    );
  }
  const isShown = control || !isPublic || context?.watched === agent.id;
  return (
    <>
      {!isShown ? (
        <>
          <p>
            Everyone who uses this agent shares one desktop. They can see tabs from Only me threads
            too.
          </p>
          <div>
            <Button variant="outline" onClick={() => context?.setWatched(agent.id)}>
              <Monitor aria-hidden data-icon="inline-start" />
              Watch the computer
            </Button>
          </div>
        </>
      ) : null}
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="grid min-w-0 grow-3 basis-96 gap-3">{teach}</div>
        {isPublic && canDrive ? (
          <div className="grow basis-72">
            <Alert>
              <TriangleAlert />
              <AlertDescription>This agent’s users share signed-in accounts.</AlertDescription>
            </Alert>
          </div>
        ) : null}
      </div>
      {isShown ? (
        <Suspense fallback={<Spinner />}>
          <Picture
            key={String(control)}
            conversationId={conversationId}
            control={control}
            isCovering={isCovering}
            leave={() => handBack.current?.focus()}
            next={recording ? "Done" : "Hand back"}
          />
        </Suspense>
      ) : null}
    </>
  );
}
