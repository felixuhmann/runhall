import type { Thread } from "@company/shared";
import { cn } from "cn";
import { Clock, Laptop, Lock, Users } from "lucide-react";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { ThreadState } from "@/features/threads/components/thread-state";
import { nameOfThread } from "@/features/threads/model/threads";

interface LinesProps {
  /** Of the row. Its link is named and described by the lines. */
  id: string;
  thread: Thread;
  now: number;
}

/** Its agent and its state, its name, and who sees it and its model. */
export function ActiveLines({ id, thread, now }: LinesProps) {
  const { agent, model, device } = thread;
  const runsOn = model && device ? `${model} on ${device}` : model;
  return (
    <>
      <span
        id={`${id}-top`}
        className="flex h-5 items-center gap-1.5 text-xs pointer-coarse:pr-16 row-used:pr-28"
      >
        <Face thread={thread} />
        <span className="min-w-0 flex-1 truncate">{agent.name}</span>
        <State thread={thread} now={now} />
      </span>
      <span
        id={`${id}-name`}
        className="mt-1 block truncate text-sm leading-5 font-medium text-sidebar-foreground"
      >
        <Name thread={thread} />
      </span>
      <span id={`${id}-bottom`} className="mt-0.5 flex min-h-4 items-center gap-1.5 text-xs">
        <Audience thread={thread} />
        {model && runsOn ? (
          <span
            role="img"
            aria-label={runsOn}
            title={runsOn}
            className="ml-auto flex gap-1 *:size-3.5"
          >
            {device ? <Laptop aria-hidden /> : null}
            <ModelIcon name={model} />
          </span>
        ) : null}
      </span>
    </>
  );
}

/** Of one that was put aside. */
export function AsideLine({
  id,
  thread,
  audience,
  isOpen,
  now,
}: LinesProps & { audience: string; isOpen: boolean }) {
  return (
    <>
      <Face thread={thread} />
      <span
        id={`${id}-name`}
        className={cn(
          "min-w-0 flex-1 truncate text-sm group-hover/thread:text-sidebar-foreground",
          isOpen && "text-sidebar-foreground",
        )}
      >
        <Name thread={thread} />
      </span>
      <span
        id={`${id}-top`}
        className="flex h-6 items-center text-xs pointer-coarse:pr-16 row-used:w-12"
      >
        <span className="sr-only">{thread.agent.name}</span>
        <State thread={thread} now={now} />
      </span>
      <span id={`${id}-bottom`} className="sr-only">
        {audience}
      </span>
    </>
  );
}

const Face = ({ thread: { agent } }: { thread: Thread }) => (
  <span aria-hidden className="shrink-0 text-sm leading-none">
    {agent.face}
  </span>
);

const Name = ({ thread }: { thread: Thread }) => (
  <>
    {thread.routine ? (
      <Clock role="img" aria-label="Run of" className="mr-1.5 mb-0.5 inline size-3.5" />
    ) : null}
    {nameOfThread(thread)}
  </>
);

/** Makes room for what can be done with the thread while someone uses the row. */
const State = ({ thread, now }: { thread: Thread; now: number }) => (
  <span className="flex shrink-0 tabular-nums row-used:pointer-events-none row-used:absolute row-used:opacity-0">
    <ThreadState thread={thread} now={now} />
  </span>
);

function Audience({ thread: { shared, owners } }: { thread: Thread }) {
  return shared ? (
    <>
      <Users role="img" aria-label="Shared, owned by" className="size-3.5 shrink-0" />
      <span className="truncate">{owners.map(({ name }) => name).join(", ")}</span>
    </>
  ) : (
    <>
      <Lock aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">Only me</span>
    </>
  );
}
