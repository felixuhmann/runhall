import { endpoints } from "@company/shared";
import type { Desktop } from "@company/shared";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hand, Monitor, MousePointer2, Power } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { PendingButton } from "@/components/buttons";
import { ErrorText, Loaded } from "@/components/feedback";
import { Button } from "@/components/ui/button";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { call } from "@/lib/api";
import { explain, wakeProblems } from "@/lib/messages";
import { computerQuery, desktopQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

const Picture = lazy(() => import("./live-desktop.tsx"));

interface Place {
  conversationId: string;
  agent: { id: string; name: string };
}

export function ComputerPanel({
  agent,
  conversationId,
  working = false,
  reason,
}: Place & { working?: boolean; reason?: string }) {
  const { workspace } = useShell();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    ...desktopQuery(workspace.id, conversationId),
    enabled: open || reason === undefined,
    refetchInterval: ({ state }) =>
      state.data?.state !== "unavailable" &&
      (open || working || (state.data?.state === "awake" && state.data.driver?.isYou))
        ? 2000
        : false,
  });
  const current = query.data;
  if (!reason && current?.state === "unavailable") {
    return null;
  }
  const awake = current?.state === "awake" ? current : null;
  const driver = awake?.driver;
  const mini = !open && working && awake && !driver && !query.error;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-3 text-sm">
        {mini ? (
          <div className="pointer-events-none w-32" inert>
            <Suspense fallback={<Spinner />}>
              <Picture conversationId={conversationId} control={false} small />
            </Suspense>
          </div>
        ) : null}
        <SheetTrigger render={<Button size="sm" variant="outline" />}>
          <Monitor aria-hidden data-icon="inline-start" />
          {reason ? "Open computer" : "Computer"}
        </SheetTrigger>
        {driver && !reason ? (
          <span className="min-w-0 truncate text-muted-foreground" role="status">
            {driver.isYou ? "You have control" : driver.name + " has control"}
          </span>
        ) : null}
      </div>
      <SheetContent className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-5xl">
        <SheetHeader className="mr-10 wrap-anywhere">
          <SheetTitle>{agent.name}’s computer</SheetTitle>
          <SheetDescription>
            {reason ?? "Watch live or take over to use the computer yourself."}
          </SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-4 wrap-anywhere">
          <Loaded query={query}>
            {(desktop) =>
              desktop.state === "awake" ? (
                <Controls desktop={desktop} conversationId={conversationId} />
              ) : desktop.state === "asleep" ? (
                <Wake agentId={agent.id} />
              ) : (
                <p>This server has no computers.</p>
              )
            }
          </Loaded>
        </div>
      </SheetContent>
    </Sheet>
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
    return <p>Its files are missing. Open the computer in the agent settings to start again.</p>;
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
  conversationId,
  desktop: { driver, canDrive, isPublic },
}: {
  conversationId: string;
  desktop: Extract<Desktop, { state: "awake" }>;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const client = useQueryClient();
  const { queryKey } = desktopQuery(workspaceId, conversationId);
  const change = useMutation({
    mutationFn: (give: boolean) =>
      call(give ? endpoints.handBack : endpoints.takeOver, { workspaceId, conversationId }, null),
    onSuccess: async (desktop) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, desktop);
    },
  });
  const control = driver?.isYou === true;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status">
          {control
            ? "You are using this computer. The agent sees nothing until you hand it back."
            : driver
              ? driver.name +
                " is using this computer. The screen is private until they hand it back."
              : "You are watching."}
        </p>
        {canDrive && (!driver || control) ? (
          <PendingButton
            icon={control ? Hand : MousePointer2}
            pending={change.isPending}
            onClick={() => change.mutate(control)}
          >
            {control ? "Hand back" : "Take over"}
          </PendingButton>
        ) : null}
      </div>
      {isPublic ? (
        <p>Everyone who uses this agent can use the accounts you sign in to here.</p>
      ) : null}
      <p className="text-muted-foreground">
        Control goes back to the agent after 5 minutes without a click or a keypress.
        {driver
          ? " At " + new Date(driver.until).toLocaleTimeString() + " if nothing changes."
          : ""}
      </p>
      {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
      {!driver || control ? (
        <Suspense fallback={<Spinner />}>
          <Picture key={String(control)} conversationId={conversationId} control={control} />
        </Suspense>
      ) : null}
    </>
  );
}
