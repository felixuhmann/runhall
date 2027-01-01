import { cn } from "cn";
import { ChevronRight, FileText, Lock, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useMatch } from "react-router";
import { Hint } from "@/components/common/hint";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { usePageDrag } from "@/features/pages/hooks/use-page-drag";
import type { Tree } from "@/features/pages/hooks/use-page-drag";
import { pagePath } from "@/features/pages/model/address";
import type { PageNode } from "@/features/pages/model/tree";

/** Deeper levels stop indenting, so a long chain of pages keeps its titles readable. */
const INDENTED_LEVELS = 4;

/** A page of the tree with those below it. */
export function PageItem({
  node: { id, title, restricted, children },
  tree,
  level,
}: {
  node: PageNode;
  tree: Tree;
  level: number;
}) {
  const [isOpen, setIsOpen] = useState(true);
  const to = pagePath(tree.workspaceId, id);
  const isActive = useMatch({ path: to, end: false }) !== null;
  const hasChildren = children.length > 0;
  const below = children.map((child) => (
    <PageItem key={child.id} node={child} tree={tree} level={level + 1} />
  ));
  const { row, mark, isDragged } = usePageDrag(tree, id, hasChildren && isOpen, () => {
    setIsOpen(true);
  });
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} render={<SidebarMenuItem />}>
      <SidebarMenuButton
        isActive={isActive}
        className={cn(
          // Going over the words or the icon would count as leaving the row.
          "*:pointer-events-none",
          hasChildren && "pr-14!",
          isDragged && "opacity-50",
          mark === "before" && "shadow-[inset_0_2px_0_var(--ring)]",
          (mark === "after" || mark === "first") && "shadow-[inset_0_-2px_0_var(--ring)]",
          mark === "inside" && "bg-sidebar-accent ring-2 ring-inset",
        )}
        render={
          <Link to={to} title={title} aria-current={isActive ? "page" : undefined} {...row} />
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
