import { endpoints } from "@company/shared";
import type { Agent, Computer } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderX, Monitor, MonitorOff, Moon, Power, RotateCcw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { EmptyState, ErrorText, Loaded } from "@/components/common/feedback";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { computerQuery } from "@/features/computers/api/queries";
import { wakeProblems } from "@/features/computers/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { formatSize } from "@/lib/format/numbers";

/** The computer that this person works on with an agent. */
export function ComputerSettings({ agent }: { agent: Agent }) {
  return agent.yours ? (
    <OwnComputer agent={agent} />
  ) : (
    <EmptyState
      icon={Monitor}
      title="You have no computer here"
      body={
        agent.access.kind === "public"
          ? "You can edit this agent. You need access to use its computer."
          : `Everyone who uses ${agent.name} has a computer of their own with it. You do not use it.`
      }
    />
  );
}

function OwnComputer({ agent }: { agent: Agent }) {
  const { workspace } = useShell();
  const query = useQuery({
    ...computerQuery(workspace.id, agent.id),
    // It wakes up in seconds, and falls asleep on its own.
    refetchInterval: ({ state }) => (state.data?.state === "waking" ? 1000 : 5000),
  });
  return (
    <Loaded query={query}>
      {(computer) =>
        computer.state === "unavailable" ? (
          <EmptyState
            icon={MonitorOff}
            title="There are no computers here"
            body="This server has no Docker for them, so agents cannot run commands or open files. Whoever runs the server can add it."
          />
        ) : (
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              {agent.access.kind === "public"
                ? `Everyone who can use ${agent.name} shares this computer, with every file and program on it. It is the same in every thread.`
                : `This computer is only yours, and the same in all your threads with ${agent.name}. Teammates have one of their own.`}
            </p>
            {computer.state === "lost" ? (
              <Lost agent={agent} />
            ) : (
              <State agent={agent} computer={computer} />
            )}
          </div>
        )
      }
    </Loaded>
  );
}

type Working = Exclude<Computer, { state: "unavailable" | "lost" }>;

const looks: Record<Working["state"], { icon: LucideIcon; title: string }> = {
  asleep: { icon: Moon, title: "Asleep" },
  waking: { icon: Power, title: "Waking up" },
  awake: { icon: Monitor, title: "Awake" },
};

function describe(computer: Working): string {
  if (computer.state === "waking") {
    return computer.problem === "too_many_awake"
      ? "It waits until another computer is asleep, because as many are awake as this server allows."
      : "This takes a few seconds. The first time and after an update it takes longer.";
  }
  return computer.state === "awake"
    ? `It falls asleep after half an hour without use, or sooner when another computer needs its place.${computer.homeBytes === null ? "" : ` Its files take ${formatSize(computer.homeBytes)}.`}`
    : "It wakes up by itself when the agent uses it, and keeps its files.";
}

function State({ agent, computer }: { agent: Agent; computer: Working }) {
  const wake = useAsk(agent, endpoints.wakeComputer);
  const { icon: Icon, title } = looks[computer.state];
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <span role="status" className="flex items-center gap-2">
              <Icon aria-hidden className="size-4" />
              {title}
            </span>
          </CardTitle>
          <CardDescription>{describe(computer)}</CardDescription>
          {computer.state === "awake" ? null : (
            <CardAction>
              <PendingButton
                icon={Power}
                variant="outline"
                pending={wake.isPending || computer.state === "waking"}
                onClick={() => {
                  wake.mutate();
                }}
              >
                Wake up
              </PendingButton>
            </CardAction>
          )}
        </CardHeader>
      </Card>
      {wake.error ? (
        <ErrorText>{explain(wake.error)}</ErrorText>
      ) : computer.state === "asleep" && computer.problem ? (
        <ErrorText>{wakeProblems[computer.problem]}</ErrorText>
      ) : null}
    </>
  );
}

function Lost({ agent }: { agent: Agent }) {
  const reset = useAsk(agent, endpoints.resetComputer);
  const [isAsking, setIsAsking] = useState(false);
  return (
    <Alert variant="destructive">
      <FolderX />
      <AlertTitle>The files of this computer are gone</AlertTitle>
      <AlertDescription>
        <p>
          Its home folder is missing on the server, so it stays off. Whoever runs the server may
          have a copy. Files in your threads are still there.
        </p>
        <Button
          variant="outline"
          className="mt-3"
          onClick={() => {
            setIsAsking(true);
          }}
        >
          <RotateCcw aria-hidden data-icon="inline-start" />
          Start with an empty computer
        </Button>
        <Confirm
          icon={RotateCcw}
          isOpen={isAsking}
          onOpenChange={setIsAsking}
          title="Start with an empty computer?"
          body={`${agent.name} gets an empty home folder. A copy of the old one can no longer be put back after this.`}
          action="Start empty"
          mutation={reset}
          onDone={() => {
            setIsAsking(false);
          }}
        />
      </AlertDescription>
    </Alert>
  );
}

function useAsk(
  agent: Agent,
  endpoint: typeof endpoints.wakeComputer | typeof endpoints.resetComputer,
) {
  const { workspace } = useShell();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => call(endpoint, { workspaceId: workspace.id, agentId: agent.id }, null),
    onSuccess: (computer) => {
      client.setQueryData(computerQuery(workspace.id, agent.id).queryKey, computer);
    },
  });
}
