import { endpoints } from "@company/shared";
import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Eye, FileText, History, MoreHorizontal, Trash2 } from "lucide-react";
import { Suspense, lazy, useState } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Boundary } from "@/components/boundary";
import { Confirm } from "@/components/confirm";
import { Markdown } from "@/components/markdown";
import { Screen } from "@/components/screen";
import { VisibilityMenu } from "@/components/visibility-menu";
import { Alert, AlertDescription } from "@/components/ui/alert";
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

const PageEditor = lazy(() => import("@/components/editor/page-editor"));

export function PageScreen() {
  const { workspace } = useShell();
  const query = usePage();
  const [hasDraft, setHasDraft] = useState(false);
  return (
    // Losing access must not take away text that is saved nowhere. Its writer can still copy it.
    <LoadedScreen query={hasDraft ? { ...query, error: null } : query} workspace={workspace}>
      {(page) => <PageView key={page.id} page={page} onDraft={setHasDraft} />}
    </LoadedScreen>
  );
}

/** What someone has opened around the text. */
type Open = "menu" | "visibility" | "trash" | null;

/** Whoever can read a page can write in it. It shows as text until the editor has loaded. */
function PageView({ page, onDraft }: { page: Page; onDraft: (isUnsaved: boolean) => void }) {
  const { workspace } = useShell();
  const { data: pages = [] } = useQuery(pagesQuery(workspace.id));
  // Kept here, because the editor replaces what stands around the text when it has loaded.
  const [open, setOpen] = useState<Open>(null);
  const navigate = useNavigate();
  const trash = useChange(workspace.id, () =>
    call(endpoints.trashPage, { workspaceId: workspace.id, pageId: page.id }, null),
  );
  const below = pages.filter(({ parentId }) => parentId === page.id);
  const trail = useTrail(page.parentId);
  const description = `${describeReaders(page.access, workspace)} · Edited by ${page.lastEdit.by}, ${formatInstant(page.lastEdit.at)}`;
  const actions = (items?: ReactNode) => (
    <>
      {page.canManageAccess ? (
        <VisibilityMenu
          page={page}
          isOpen={open === "visibility"}
          onOpenChange={(isOpen) => {
            setOpen(isOpen ? "visibility" : null);
          }}
        />
      ) : null}
      <PageMenu page={page} open={open} onOpen={setOpen}>
        {items}
      </PageMenu>
    </>
  );
  const children = (
    <section className="grid gap-2 empty:hidden">
      {below.length > 0 ? <h2 className="text-sm font-medium">Pages below this one</h2> : null}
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
  );
  const reading = (note?: ReactNode) => (
    <Screen
      isDocument
      title={page.title}
      workspace={workspace.name}
      trail={trail}
      description={description}
      actions={actions()}
    >
      {note}
      <PageBody text={page.body} />
      {children}
    </Screen>
  );
  return (
    <>
      <Boundary
        resetKey={page.id}
        fallback={() =>
          reading(
            <Alert role="note">
              <AlertDescription>
                The editor did not load, so you can only read. Reload the window to try again.
              </AlertDescription>
            </Alert>,
          )
        }
      >
        <Suspense fallback={reading()}>
          <PageEditor
            page={page}
            onDraft={onDraft}
            trail={trail}
            description={description}
            actions={actions}
          >
            {children}
          </PageEditor>
        </Suspense>
      </Boundary>
      <Confirm
        isOpen={open === "trash"}
        onOpenChange={(isOpen) => {
          setOpen(isOpen ? "trash" : null);
        }}
        icon={Trash2}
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

function PageMenu({
  page,
  open,
  onOpen,
  children,
}: {
  page: Page;
  open: Open;
  onOpen: (open: Open) => void;
  children: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <DropdownMenu
      open={open === "menu"}
      onOpenChange={(isOpen) => {
        onOpen(isOpen ? "menu" : null);
      }}
    >
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
      >
        <MoreHorizontal aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {children}
        {page.canManageAccess ? (
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => {
              onOpen("visibility");
            }}
          >
            <Eye />
            Visibility
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem render={<Link to={`${pagePath(workspace.id, page.id)}/history`} />}>
          <History />
          History
        </DropdownMenuItem>
        {page.id === workspace.id ? null : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              closeOnClick={false}
              onClick={() => {
                onOpen("trash");
              }}
            >
              <Trash2 />
              Move to Trash
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PageBody({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.trim() ? (
    <div className="page-text">
      <Markdown workspaceId={workspace.id} text={text} />
    </div>
  ) : (
    <p className="text-sm text-muted-foreground">This page is empty.</p>
  );
}
