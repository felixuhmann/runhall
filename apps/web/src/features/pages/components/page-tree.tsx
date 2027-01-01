import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useLocation } from "react-router";
import { ErrorText } from "@/components/common/feedback";
import { Hint } from "@/components/common/hint";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { pagesQuery, useReloadPagesAt } from "@/features/pages/api/queries";
import { PageItem } from "@/features/pages/components/page-item";
import type { Drag, Tree } from "@/features/pages/hooks/use-page-drag";
import { isBelow, moveTo, pageTree } from "@/features/pages/model/tree";
import { useMovePage } from "@/features/pages/parts/use-move-page";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { explain } from "@/lib/api/explain";

/** The pages this person can read. Dragging a page changes its order, or puts it below another. */
export function PageTree({ workspaceId }: { workspaceId: string }) {
  const { pathname } = useLocation();
  const { data: pages = [], error, isPending } = useQuery(pagesQuery(workspaceId));
  const { create, isPending: isCreating } = useNewPage(workspaceId);
  const move = useMovePage(workspaceId);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Each move checks which pages this person can still read.
  useReloadPagesAt(workspaceId, pathname);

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
