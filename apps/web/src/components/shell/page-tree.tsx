import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, FileText, Lock, Plus } from "lucide-react";
import { useEffect } from "react";
import { Link, useLocation, useMatch } from "react-router";
import { ErrorText } from "@/components/feedback";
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
import { explain } from "@/lib/messages";
import { useNewPage } from "@/lib/new-page";
import { pagePath, pageTree } from "@/lib/pages";
import type { PageNode } from "@/lib/pages";
import { pagesQuery } from "@/lib/queries";

/** The pages this person can read. A new page goes below the one that is open. */
export function PageTree({ workspaceId }: { workspaceId: string }) {
  const client = useQueryClient();
  const { pathname } = useLocation();
  const pages = useQuery(pagesQuery(workspaceId));
  const { create, isPending } = useNewPage(workspaceId);

  // Each move checks which pages this person can still read.
  useEffect(() => {
    void client.invalidateQueries({ queryKey: pagesQuery(workspaceId).queryKey });
  }, [client, workspaceId, pathname]);

  const openPage = useMatch("/w/:workspaceId/brain/:pageId/*")?.params.pageId;
  const parent = pages.data?.find(({ id }) => id === openPage)?.id ?? workspaceId;
  return (
    <nav aria-label="Pages">
      <SidebarGroup>
        <SidebarGroupLabel>Pages</SidebarGroupLabel>
        <SidebarGroupAction
          title="New page"
          aria-label="New page"
          disabled={isPending}
          onClick={() => {
            create(parent);
          }}
        >
          <Plus aria-hidden />
        </SidebarGroupAction>
        <SidebarGroupContent>
          {pages.error && !pages.data ? <ErrorText>{explain(pages.error)}</ErrorText> : null}
          <SidebarMenu>
            {pages.isPending ? <SidebarMenuSkeleton showIcon /> : null}
            {pageTree(pages.data ?? [], workspaceId).map((node) => (
              <PageItem key={node.id} node={node} workspaceId={workspaceId} level={0} />
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </nav>
  );
}

/** Deeper levels stop indenting, so a long chain of pages keeps its titles readable. */
const INDENTED_LEVELS = 4;

function PageItem({
  node: { id, title, restricted, children },
  workspaceId,
  level,
}: {
  node: PageNode;
  workspaceId: string;
  level: number;
}) {
  const to = pagePath(workspaceId, id);
  const isActive = useMatch({ path: to, end: false }) !== null;
  const link = (
    <SidebarMenuButton
      isActive={isActive}
      render={<Link to={to} title={title} aria-current={isActive ? "page" : undefined} />}
    >
      <FileText aria-hidden />
      <span className="truncate">{title}</span>
      {restricted ? <Lock aria-label="Selected readers only" className="ml-auto" /> : null}
    </SidebarMenuButton>
  );
  if (children.length === 0) {
    return <SidebarMenuItem>{link}</SidebarMenuItem>;
  }
  const below = children.map((child) => (
    <PageItem key={child.id} node={child} workspaceId={workspaceId} level={level + 1} />
  ));
  return (
    <Collapsible defaultOpen className="group/collapsible" render={<SidebarMenuItem />}>
      {link}
      <CollapsibleTrigger render={<SidebarMenuAction aria-label={`Pages below ${title}`} />}>
        <ChevronRight
          aria-hidden
          className="transition-transform group-data-open/collapsible:rotate-90"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        {level < INDENTED_LEVELS ? (
          <SidebarMenuSub className="mr-0 gap-0 py-0 pr-0">{below}</SidebarMenuSub>
        ) : (
          <SidebarMenu>{below}</SidebarMenu>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
