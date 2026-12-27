import { endpoints } from "@company/shared";
import type { Desktop } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hand, Lock, Monitor, MousePointer2, Power, TriangleAlert, X } from "lucide-react";
import { createContext, lazy, Suspense, use, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Card } from "@/components/ui/card";
import { useIsMobile } from "@/hooks/use-mobile";
import { useShell } from "@/hooks/use-shell";
import { agentComputerPath } from "@/lib/agents";
import { PendingButton } from "@/components/buttons";
import { TaskContext } from "@/components/chat/task-group";
import { EmptyState, ErrorText, Loaded } from "@/components/feedback";
import { useFoldedThreads } from "@/components/shell/threads-sidebar";
import { OpenDrafts, Teach } from "@/components/teaching";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { call } from "@/lib/api";
import { explain, wakeProblems } from "@/lib/messages";
import { computerQuery, desktopQuery } from "@/lib/queries";

const Picture = lazy(() => import("./live-desktop.tsx"));

interface Place {
  conversationId: string;
  agent: { id: string; name: string };
}

type View = Place & { reason?: string };
const ComputerContext = createContext<{
  open: (view: View) => void;
  current: View | null;
  watched: string | null;
  setWatched: (id: string) => void;
} | null>(null);

/** The same panel opens from the chat or from a card, including a card from a task. */
export function ComputerSpace({ children }: { children: ReactNode }) {
  const [current, open] = useState<View | null>(null);
  const [watched, setWatched] = useState<string | null>(null);
  const mobile = useIsMobile();
  useFoldedThreads(current !== null && !mobile);
  const close = () => open(null);
  const title = current?.agent.name + "’s computer";
  const body = current && <DesktopView key={current.conversationId} {...current} />;
  return (
    <ComputerContext value={{ open, current, watched, setWatched }}>
      <div className="flex h-full min-h-0 flex-1">
        <div className="min-w-0 flex-1">{children}</div>
        {current &&
          (mobile ? (
            <Sheet open onOpenChange={close}>
              <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-none">
                <SheetHeader className="mr-10 wrap-anywhere">
                  <SheetTitle>{title}</SheetTitle>
                  <SheetDescription className="sr-only">Live desktop</SheetDescription>
                </SheetHeader>
                {body}
              </SheetContent>
            </Sheet>
          ) : (
            <aside aria-label={title} className="w-1/2 overflow-y-auto border-l text-sm">
              <div className="flex items-center justify-between gap-2 p-4">
                <h2 className="font-medium wrap-anywhere">{title}</h2>
                <Button size="icon-sm" variant="ghost" aria-label="Close computer" onClick={close}>
                  <X />
                </Button>
              </div>
              {body}
            </aside>
          ))}
      </div>
    </ComputerContext>
  );
}

const statusOf = ({ driver, recording }: Extract<Desktop, { state: "awake" }>) => {
  if (recording) {
    return recording.isOver ? "Your recording waits for Done" : "You are recording a task";
  }
  return driver && (driver.isYou ? "You have control" : driver.name + " has control");
};

export function ComputerPanel({ working = false, ...view }: View & { working?: boolean }) {
  const { workspace } = useShell();
  const panel = use(ComputerContext);
  const { conversationId, reason, agent } = view;
  const open = panel?.current?.conversationId === conversationId;
  const query = useQuery({
    ...desktopQuery(workspace.id, conversationId),
    enabled: !open && !reason,
    refetchInterval: ({ state: { data } }) => {
      if (data?.state === "unavailable") {
        return false;
      }
      const desktop = data?.state === "awake" ? data : null;
      const isBusy = working || desktop?.driver?.isYou || desktop?.recording;
      // A teammate can take control or give it back at any time.
      return isBusy ? 2000 : 5000;
    },
  });
  const current = query.data;
  if (!panel || (!reason && current?.state === "unavailable")) {
    return null;
  }
  const show = () => panel.open(view);
  const awake = current?.state === "awake" ? current : null;
  const status = awake && statusOf(awake);
  if (
    !reason &&
    !open &&
    working &&
    awake &&
    !status &&
    !query.error &&
    (!awake.isPublic || panel.watched === agent.id)
  ) {
    return (
      <div className="flex items-end gap-3">
        <div className="w-32">
          <Card size="sm">
            <button type="button" aria-label="Watch the computer" onClick={show}>
              <AspectRatio ratio={8 / 5} className="pointer-events-none">
                <Suspense fallback={<Spinner />}>
                  <Picture conversationId={conversationId} control={false} small />
                </Suspense>
              </AspectRatio>
            </button>
          </Card>
        </div>
        <OpenDrafts agentId={agent.id} conversationId={conversationId} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <Button size="sm" variant="outline" onClick={show}>
        <Monitor aria-hidden data-icon="inline-start" />
        {reason ? "Open computer" : "Computer"}
      </Button>
      {status && !reason ? (
        <span className="min-w-0 truncate text-muted-foreground" role="status">
          {status}
        </span>
      ) : null}
      {reason ? null : <OpenDrafts agentId={agent.id} conversationId={conversationId} />}
    </div>
  );
}

function DesktopView({ agent, conversationId, reason }: View) {
  const { workspace } = useShell();
  const query = useQuery({
    ...desktopQuery(workspace.id, conversationId),
    refetchInterval: ({ state: { data } }) =>
      data?.state === "awake" && data.recording ? 1000 : 2000,
  });
  const waiting = use(TaskContext)?.conversation.requests.find(
    (card) =>
      card.kind === "takeover" &&
      card.state === "open" &&
      card.conversationId === conversationId &&
      (!reason || card.title === reason),
  );
  const busy = query.data?.state === "awake" && query.data.driver;
  return (
    <div className="grid gap-3 px-4 pb-4 wrap-anywhere">
      {waiting && !busy ? <p>{waiting.title}</p> : null}
      <Loaded query={query}>
        {(desktop) =>
          desktop.state === "awake" ? (
            <Controls desktop={desktop} conversationId={conversationId} agent={agent} />
          ) : desktop.state === "asleep" ? (
            <Wake agentId={agent.id} />
          ) : (
            <p>This server has no computers.</p>
          )
        }
      </Loaded>
    </div>
  );
}

function Wake({ agentId }: { agentId: string }) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const client = useQueryClient();
  const options = computerQuery(workspaceId, agentId);
  const { data } = useQuery({ ...options, refetchInterval: 1000 });
  const wake = useMutation({
    mutationFn: () => call(endpoints.wakeComputer, { workspaceId, agentId }, null),
    onSuccess: (computer) => client.setQueryData(options.queryKey, computer),
  });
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

function Controls({
  agent,
  conversationId,
  desktop: { driver, canDrive, isPublic, recording },
}: Place & {
  desktop: Extract<Desktop, { state: "awake" }>;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const client = useQueryClient();
  const panel = use(ComputerContext);
  /** Where the keyboard goes from the picture: Hand back, or Done while recording. */
  const handBack = useRef<HTMLButtonElement>(null);
  const { queryKey } = desktopQuery(workspaceId, conversationId);
  const change = useMutation({
    mutationFn: (give: boolean) =>
      call(give ? endpoints.handBack : endpoints.takeOver, { workspaceId, conversationId }, null),
    onSuccess: async (desktop) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, desktop);
      if (desktop.state === "awake" && desktop.driver?.isYou) {
        panel?.setWatched(agent.id);
      }
    },
  });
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
  const watching = control || !isPublic || panel?.watched === agent.id;
  const minutes = driver && Math.max(1, Math.ceil(driver.remainingMs / 60_000));
  return (
    <>
      {!watching ? (
        <p>
          Everyone who uses this agent shares one desktop. They can see tabs from Only me threads
          too.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {watching ? (
          <p role="status">{control ? "You have control" : "You are watching"}</p>
        ) : (
          <Button variant="outline" onClick={() => panel?.setWatched(agent.id)}>
            <Monitor aria-hidden data-icon="inline-start" />
            Watch the computer
          </Button>
        )}
        {canDrive && !recording ? (
          <PendingButton
            ref={handBack}
            icon={control ? Hand : MousePointer2}
            pending={change.isPending}
            onClick={() => change.mutate(control)}
          >
            {control ? "Hand back" : "Take over"}
          </PendingButton>
        ) : null}
      </div>
      {teach}
      {isPublic && canDrive ? (
        <Alert>
          <TriangleAlert />
          <AlertDescription>This agent’s users share signed-in accounts.</AlertDescription>
        </Alert>
      ) : null}
      {minutes ? (
        <p className="text-muted-foreground">Goes back in {minutes} min without input</p>
      ) : null}
      {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
      {watching ? (
        <Suspense fallback={<Spinner />}>
          <Picture
            key={String(control)}
            conversationId={conversationId}
            control={control}
            leave={() => handBack.current?.focus()}
            next={recording ? "Done" : "Hand back"}
          />
        </Suspense>
      ) : null}
    </>
  );
}
