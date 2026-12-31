import type { AgentSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { MessagesSquare, PanelRight, Plus } from "lucide-react";
import { createContext, use, useLayoutEffect, useMemo, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Link, useLocation, useParams } from "react-router";
import { PanelEdge } from "@/components/common/panel-edge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { agentPath, agentsPath } from "@/features/agents/model/agents";
import { AgentFace } from "@/features/people/parts/names";
import { AgentRoutines } from "@/features/routines/parts/agent-routines";
import { ThreadList } from "@/features/threads/components/thread-list";
import { THREADS, usePanel } from "@/hooks/use-panel";
import { useShell } from "@/hooks/use-shell";
import { useIsWide } from "@/hooks/use-wide";
import { agentsQuery } from "@/lib/queries";

interface Threads {
  isShown: boolean;
  toggle: () => void;
  setFolds: Dispatch<SetStateAction<number>>;
}
const ThreadsContext = createContext<Threads | null>(null);

/**
 * The threads on the right of everything in Agents: those of the agent in the address, or of all.
 * Without room beside the content, they open over it.
 */
export function ThreadsSpace({ children }: { children: ReactNode }) {
  const { workspace } = useShell();
  const { agentId = null } = useParams();
  const { pathname, key } = useLocation();
  const isWide = useIsWide();
  const panel = usePanel(THREADS);
  /** How many wide things are open in the middle. A task can open one above that of its thread. */
  const [folds, setFolds] = useState(0);
  const isFolded = folds > 0;
  /** The visit on which they opened over the content, so that choosing anything closes them. */
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  if (openedAt !== null && openedAt !== key) {
    // Going back leads to the same visit again, and does not open them there.
    setOpenedAt(null);
  }
  const { data: agents } = useQuery(agentsQuery(workspace.id));
  // An agent that someone can only change has no threads for them.
  const hasThreads =
    !agents || agents.some(({ id, canUse }) => canUse && (agentId === null || id === agentId));
  // Without room, All agents shows them in the middle, which is empty there.
  const isInMiddle = !isWide && pathname === agentsPath(workspace.id);
  const isBeside = isWide && hasThreads && panel.isOpen;
  const isShown = isBeside && !isFolded;
  const { setIsOpen } = panel;
  const shared = useMemo(() => {
    const toggle = () => {
      if (isWide && !isFolded) {
        setIsOpen(!isShown);
      } else {
        setOpenedAt(key);
      }
    };
    return hasThreads && !isInMiddle ? { isShown, toggle, setFolds } : null;
  }, [hasThreads, isInMiddle, isShown, isWide, isFolded, setIsOpen, key]);
  const routines = agentId ? <AgentRoutines key={agentId} agentId={agentId} /> : null;
  const list = <ThreadList key={agentId} agentId={agentId} />;
  return (
    <ThreadsContext value={shared}>
      <div ref={panel.space} className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
        {isBeside ? (
          <aside
            // Folded, it keeps its open groups and how far someone scrolled.
            hidden={isFolded}
            aria-label="Threads"
            style={{ width: panel.width }}
            className="relative flex shrink-0 flex-col border-l bg-sidebar"
          >
            <PanelEdge label="threads" side="right" panel={panel} />
            {routines}
            <div className="flex h-14 shrink-0 items-center justify-between pr-3 pl-4.5">
              <h2 className="text-base font-semibold tracking-tight">Threads</h2>
              <NewMessage agentId={agentId} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{list}</div>
          </aside>
        ) : null}
      </div>
      <Sheet
        open={(!isWide || isFolded) && openedAt === key}
        onOpenChange={() => {
          setOpenedAt(null);
        }}
      >
        <SheetContent className="gap-0 bg-sidebar data-[side=right]:w-5/6">
          {routines}
          <SheetHeader className="h-13 flex-row items-center justify-between py-0 pr-12 pl-4.5">
            <SheetTitle>Threads</SheetTitle>
            <SheetDescription className="sr-only">
              {agentId ? "With this agent" : "Of all agents"}
            </SheetDescription>
            <NewMessage agentId={agentId} />
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">{list}</div>
        </SheetContent>
      </Sheet>
    </ThreadsContext>
  );
}

export const useAreThreadsShown = () => use(ThreadsContext)?.isShown === true;

/** In the bar of a screen that has threads beside it. */
export function ThreadsButton() {
  const isWide = useIsWide();
  const threads = use(ThreadsContext);
  if (!threads) {
    return null;
  }
  const { isShown, toggle } = threads;
  const label = isShown ? "Hide threads" : "Show threads";
  return isWide ? (
    <Button variant="ghost" size="icon-sm" title={label} aria-label={label} onClick={toggle}>
      <PanelRight aria-hidden />
    </Button>
  ) : (
    <Button variant="outline" size="sm" onClick={toggle}>
      <MessagesSquare aria-hidden data-icon="inline-start" />
      <span className="max-md:sr-only">Threads</span>
    </Button>
  );
}

/** Makes room for something wide in the middle for as long as it is there. */
export function useFoldedThreads(isFolded: boolean) {
  const setFolds = use(ThreadsContext)?.setFolds;
  useLayoutEffect(() => {
    if (isFolded && setFolds) {
      setFolds((folds) => folds + 1);
      return () => {
        setFolds((folds) => folds - 1);
      };
    }
  }, [isFolded, setFolds]);
}

/** Starts a message to the open agent, or asks to which one. */
export function NewMessage({ agentId }: { agentId: string | null }) {
  const { workspace } = useShell();
  const { data: agents = [] } = useQuery(agentsQuery(workspace.id));
  const look = buttonVariants({ variant: "ghost", size: "icon-sm" });
  if (agentId) {
    return (
      <Link to={agentPath(workspace.id, agentId)} title="New message" className={look}>
        <Plus aria-hidden />
        <span className="sr-only">New message</span>
      </Link>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger title="New message" render={<button type="button" className={look} />}>
        <Plus aria-hidden />
        <span className="sr-only">New message</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-72 min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Write to</DropdownMenuLabel>
          {agents
            .filter(({ canUse }) => canUse)
            .map((agent) => (
              <AgentItem key={agent.id} agent={agent} to={agentPath(workspace.id, agent.id)} />
            ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AgentItem({ agent: { face, name }, to }: { agent: AgentSummary; to: string }) {
  return (
    <DropdownMenuItem render={<Link to={to} />}>
      <AgentFace face={face} />
      <span className="truncate">{name}</span>
    </DropdownMenuItem>
  );
}
