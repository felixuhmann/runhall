import { endpoints } from "@company/shared";
import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileText, History, MoreHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { Markdown } from "@/components/markdown";
import { ShareDialog } from "@/components/page-access";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Item, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { call } from "@/lib/api";
import { describeReaders, formatInstant } from "@/lib/messages";
import { pagePath, pagesAbove } from "@/lib/pages";
import { pageQuery, pagesQuery, useChange } from "@/lib/queries";
import { LoadedScreen, useShell } from "@/routes/shell";

export function Home() {
  const { workspace } = useShell();
  return <Navigate to={pagePath(workspace.id, workspace.id)} replace />;
}

/** Loads the page that the URL names. */
export function usePage() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  return useQuery(pageQuery(workspace.id, pageId));
}

/** The pages above one, as steps on the way to it. */
export function useTrail(parentId: string | null) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  return pagesAbove(pages, parentId).map(({ id, title }) => ({
    label: title,
    to: pagePath(workspace.id, id),
  }));
}

export function PageScreen() {
  const { workspace } = useShell();
  return (
    <LoadedScreen query={usePage()} workspace={workspace}>
      {(page) => <PageView key={page.id} page={page} />}
    </LoadedScreen>
  );
}

function PageView({ page }: { page: Page }) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  const [isSharing, setIsSharing] = useState(false);
  const below = pages.filter(({ parentId }) => parentId === page.id);
  return (
    <Screen
      isDocument
      title={page.title}
      workspace={workspace.name}
      trail={useTrail(page.parentId)}
      description={`${describeReaders(page.access, workspace)} · Edited by ${page.lastEdit.by}, ${formatInstant(page.lastEdit.at)}`}
      actions={
        <>
          {page.canManageAccess ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setIsSharing(true);
              }}
            >
              Share
            </Button>
          ) : null}
          <LinkButton to={`${pagePath(workspace.id, page.id)}/edit`} size="sm">
            Edit
          </LinkButton>
          <PageMenu page={page} />
        </>
      }
    >
      {isSharing ? (
        <ShareDialog
          page={page}
          onClose={() => {
            setIsSharing(false);
          }}
        />
      ) : null}
      <PageBody text={page.body} />
      {below.length > 0 ? (
        <section className="grid gap-2">
          <h2 className="text-sm font-medium">Pages below this one</h2>
          {below.map(({ id, title }) => (
            <Item
              key={id}
              variant="outline"
              size="sm"
              render={<Link to={pagePath(workspace.id, id)} />}
            >
              <ItemMedia variant="icon">
                <FileText aria-hidden />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="wrap-anywhere">{title}</ItemTitle>
              </ItemContent>
            </Item>
          ))}
        </section>
      ) : null}
    </Screen>
  );
}

function PageMenu({ page }: { page: Page }) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isAsking, setIsAsking] = useState(false);
  const trash = useChange(workspace.id, () =>
    call(endpoints.trashPage, { workspaceId: workspace.id, pageId: page.id }, null),
  );
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem render={<Link to={`${pagePath(workspace.id, page.id)}/history`} />}>
            <History />
            History
          </DropdownMenuItem>
          {page.id === workspace.id ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  setIsAsking(true);
                }}
              >
                <Trash2 />
                Move to Trash
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm
        isOpen={isAsking}
        onOpenChange={setIsAsking}
        title={`Move ${page.title} to Trash?`}
        body="It leaves the page list and search right away. You can restore it for 30 days. Pages below it stay."
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${page.title} is in Trash.`);
          void navigate(`/w/${workspace.id}/brain/trash`, { replace: true });
        }}
      />
    </>
  );
}

export function PageBody({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.trim() ? (
    <Markdown workspaceId={workspace.id} text={text} />
  ) : (
    <p className="text-sm text-muted-foreground">This page is empty.</p>
  );
}
