import type { Page } from "@company/shared";
import { Suspense, lazy, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Navigate, useParams } from "react-router";
import { toast } from "sonner";
import { Boundary } from "@/components/common/boundary";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { TrashConfirm } from "@/components/common/trash-confirm";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useTrashPage } from "@/features/pages/api/mutations";
import { pageQuery } from "@/features/pages/api/queries";
import { MoveDialog } from "@/features/pages/components/move-dialog";
import { PageMenu } from "@/features/pages/components/page-menu";
import type { Open } from "@/features/pages/components/page-menu";
import { VisibilityMenu } from "@/features/pages/components/visibility-menu";
import { useTrail } from "@/features/pages/hooks/use-page";
import { pagePath } from "@/features/pages/model/address";
import { describeReaders } from "@/features/pages/model/wording";
import { PageBody } from "@/features/pages/parts/page-body";
import { PageRelations } from "@/features/pages/parts/page-relations";
import { Edit } from "@/features/people/parts/author";
import { useGoOn } from "@/hooks/use-go-on";
import { useShell } from "@/hooks/use-shell";

export function Home() {
  const { workspace } = useShell();
  return <Navigate to={pagePath(workspace.id, workspace.id)} replace />;
}

const PageEditor = lazy(() => import("@/features/pages/components/page-editor"));

export function PageScreen() {
  const { workspace } = useShell();
  const { pageId = "" } = useParams();
  return (
    <Shown query={pageQuery(workspace.id, pageId)}>
      {(page) => <PageView key={page.id} page={page} />}
    </Shown>
  );
}

/** Whoever can read a page can write in it. It shows as text until the editor has loaded. */
function PageView({ page }: { page: Page }) {
  const { workspace } = useShell();
  // The screen stays while the editor loads and only its parts change. A second one would take the
  // focus for its title again, from wherever someone has gone meanwhile.
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  // Kept here, because the editor brings a menu of its own when it has loaded.
  const [open, setOpen] = useState<Open>(null);
  const goOn = useGoOn();
  const trash = useTrashPage(workspace.id, page.id);
  const trail = useTrail(page.parentId);
  const description = (
    <>
      {describeReaders(page.access, workspace)} · Edited by <Edit edit={page.lastEdit} />
    </>
  );
  // What someone just wrote goes to Trash with the page, so that restoring it brings that back.
  const askToTrash = async (save?: () => Promise<boolean>) => {
    setOpen(null);
    if (!save || (await save())) {
      setOpen("trash");
    } else {
      toast.error(`${page.title} stays here, because its text is not saved.`);
    }
  };
  const actions = (items?: ReactNode, save?: () => Promise<boolean>) => (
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
      <PageMenu page={page} open={open} onOpen={setOpen} onTrash={() => void askToTrash(save)}>
        {items}
      </PageMenu>
    </>
  );
  const reading = (note?: ReactNode) => (
    <>
      {bar ? createPortal(actions(), bar) : null}
      <PageText page={page} description={description} note={note} />
    </>
  );
  return (
    <>
      <Screen
        title={page.title}
        trail={trail}
        actions={<div ref={setBar} className="flex items-center gap-2" />}
        tools={<div ref={setTools} />}
      >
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
              description={description}
              actions={actions}
              bar={bar}
              tools={tools}
            />
          </Suspense>
        </Boundary>
      </Screen>
      {open === "move" ? (
        <MoveDialog
          workspaceId={workspace.id}
          page={page}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
      <TrashConfirm
        name={page.title}
        isOpen={open === "trash"}
        onOpenChange={(isOpen) => {
          setOpen(isOpen ? "trash" : null);
        }}
        body="It leaves the page list and search right away. You can restore it for 30 days. Pages below it stay."
        mutation={trash}
        onDone={() => {
          goOn(`/w/${workspace.id}/brain/trash`, { replace: true });
        }}
      />
    </>
  );
}

/** The page to read, while nobody can write in it. */
function PageText({
  page,
  description,
  note,
}: {
  page: Page;
  description: ReactNode;
  note: ReactNode;
}) {
  const { workspace } = useShell();
  return (
    <>
      <div className="grid min-w-0 gap-1">
        <p className="text-3xl font-semibold tracking-tight wrap-anywhere">{page.title}</p>
        <p className="text-sm wrap-anywhere text-muted-foreground">{description}</p>
      </div>
      {note}
      <PageBody text={page.body} />
      <PageRelations workspaceId={workspace.id} pageId={page.id} />
    </>
  );
}
