import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronRight, FileText, Lock, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { DragEvent } from "react";
import { Link, useLocation, useMatch } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { Hint } from "@/components/common/hint";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { pagesQuery } from "@/features/pages/api/queries";
import { pagePath } from "@/features/pages/model/address";
import { isBelow, moveTo, pageTree } from "@/features/pages/model/tree";
import type { PageNode, Side } from "@/features/pages/model/tree";
import { useMovePage } from "@/features/pages/parts/use-move-page";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { explain } from "@/lib/api/explain";

/** A page on its way, and the row it is over. */
interface Drag {
  pageId: string;
  over: { id: string; side: Side } | null;
}

/** What every row of the tree shares. */
interface Tree {
  workspaceId: string;
  drag: Drag | null;
  setDrag: (drag: Drag | null) => void;
  canDropOn: (targetId: string) => boolean;
  drop: (targetId: string, side: Side) => void;
  isCreating: boolean;
  createBelow: (parentId: string) => void;
}

/** The pages this person can read. Dragging a page changes its order, or puts it below another. */
export function PageTree({ workspaceId }: { workspaceId: string }) {
  const client = useQueryClient();
  const { pathname } = useLocation();
  const { data: pages = [], error, isPending } = useQuery(pagesQuery(workspaceId));
  const { create, isPending: isCreating } = useNewPage(workspaceId);
  const move = useMovePage(workspaceId);
  const [drag, setDrag] = useState<Drag | null>(null);

  // Each move checks which pages this person can still read.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: pagesQuery(workspaceId).queryKey });
  }, [client, workspaceId, pathname]);

  const tree: Tree = {
    workspaceId,
    drag,
    setDrag,
    canDropOn: (targetId) => drag !== null && !isBelow(pages, targetId, drag.pageId),
    drop: (targetId, side) => {
      if (drag) {
        move(moveTo(pages, workspaceId, drag.pageId, { targetId, side }));
      }
      setDrag(null);
    },
    isCreating,
    createBelow: create,
  };
  return (
    <nav aria-label="Pages">
      <SidebarGroup>
        <SidebarGroupLabel>Pages</SidebarGroupLabel>
        <Hint label="New page">
          <SidebarGroupAction
            aria-label="New page"
            disabled={isCreating}
            onClick={() => {
              create(null);
            }}
          >
            <Plus aria-hidden />
          </SidebarGroupAction>
        </Hint>
        <SidebarGroupContent>
          {error && pages.length === 0 ? <ErrorText>{explain(error)}</ErrorText> : null}
          <SidebarMenu>
            {isPending ? <SidebarMenuSkeleton showIcon /> : null}
            {pageTree(pages).map((node) => (
              <PageItem key={node.id} node={node} tree={tree} level={0} />
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </nav>
  );
}

/** Deeper levels stop indenting, so a long chain of pages keeps its titles readable. */
const INDENTED_LEVELS = 4;

/** The edges of a row put a page beside it, and the middle puts it inside. */
function sideAt({ currentTarget, clientY }: DragEvent, isOpen: boolean): Side {
  const { top, height } = currentTarget.getBoundingClientRect();
  const at = (clientY - top) / height;
  if (at < 0.25) {
    return "before";
  }
  // Straight below an open row are the pages in it.
  return at > 0.75 ? (isOpen ? "first" : "after") : "inside";
}

function PageItem({
  node: { id, title, restricted, children },
  tree,
  level,
}: {
  node: PageNode;
  tree: Tree;
  level: number;
}) {
  const { workspaceId, drag, setDrag } = tree;
  const [isOpen, setIsOpen] = useState(true);
  const to = pagePath(workspaceId, id);
  const isActive = useMatch({ path: to, end: false }) !== null;
  const hasChildren = children.length > 0;
  const below = children.map((child) => (
    <PageItem key={child.id} node={child} tree={tree} level={level + 1} />
  ));
  const isExpanded = hasChildren && isOpen;
  /** Where a page goes that someone drops now. */
  const mark = drag?.over?.id === id ? drag.over.side : undefined;
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} render={<SidebarMenuItem />}>
      <SidebarMenuButton
        isActive={isActive}
        className={cn(
          // Going over the words or the icon would count as leaving the row.
          "*:pointer-events-none",
          hasChildren && "pr-14!",
          drag?.pageId === id && "opacity-50",
          mark === "before" && "shadow-[inset_0_2px_0_var(--ring)]",
          (mark === "after" || mark === "first") && "shadow-[inset_0_-2px_0_var(--ring)]",
          mark === "inside" && "bg-sidebar-accent ring-2 ring-inset",
        )}
        render={
          <Link
            to={to}
            title={title}
            aria-current={isActive ? "page" : undefined}
            draggable={id !== workspaceId}
            onDragStart={({ dataTransfer }) => {
              // Dropped into a text, it becomes a link that follows the title.
              dataTransfer.setData("text/html", `<a data-page="${id}"></a>`);
              setDrag({ pageId: id, over: null });
            }}
            onDragEnd={() => {
              setDrag(null);
            }}
            onDragOver={(event) => {
              if (!drag || !tree.canDropOn(id)) {
                return;
              }
              event.preventDefault();
              const side = sideAt(event, isExpanded);
              if (drag.over?.id !== id || drag.over.side !== side) {
                setDrag({ ...drag, over: { id, side } });
              }
            }}
            onDragLeave={() => {
              if (drag?.over?.id === id) {
                setDrag({ ...drag, over: null });
              }
            }}
            onDrop={(event) => {
              if (!tree.canDropOn(id)) {
                return;
              }
              event.preventDefault();
              const side = sideAt(event, isExpanded);
              if (side === "inside") {
                setIsOpen(true);
              }
              tree.drop(id, side);
            }}
          />
        }
      >
        <FileText aria-hidden />
        <span className="truncate">{title}</span>
        {restricted ? <Lock aria-label="Selected readers only" className="ml-auto" /> : null}
      </SidebarMenuButton>
      <Hint label={`Add a page below ${title}`}>
        <SidebarMenuAction
          aria-label={`Add a page below ${title}`}
          disabled={tree.isCreating}
          className={cn(
            "peer-hover/menu-button:opacity-100 hover:opacity-100 focus-visible:opacity-100 md:opacity-0 pointer-coarse:opacity-100",
            hasChildren && "right-7",
          )}
          onClick={() => {
            setIsOpen(true);
            tree.createBelow(id);
          }}
        >
          <Plus aria-hidden />
        </SidebarMenuAction>
      </Hint>
      {hasChildren ? (
        <>
          <Hint label={`Pages below ${title}`}>
            <CollapsibleTrigger render={<SidebarMenuAction aria-label={`Pages below ${title}`} />}>
              <ChevronRight
                aria-hidden
                className={cn("transition-transform", isOpen && "rotate-90")}
              />
            </CollapsibleTrigger>
          </Hint>
          <CollapsibleContent>
            {level < INDENTED_LEVELS ? (
              <SidebarMenuSub className="mr-0 gap-0 py-0 pr-0">{below}</SidebarMenuSub>
            ) : (
              <SidebarMenu>{below}</SidebarMenu>
            )}
          </CollapsibleContent>
        </>
      ) : null}
    </Collapsible>
  );
}
