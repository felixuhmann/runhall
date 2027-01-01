import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { FileText, History } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { useRestoreRevision } from "@/features/pages/api/mutations";
import { revisionQuery } from "@/features/pages/api/queries";
import { usePage, useTrail } from "@/features/pages/hooks/use-page";
import { pagePath } from "@/features/pages/model/address";
import { PageBody } from "@/features/pages/parts/page-body";
import { Edit } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatInstant } from "@/lib/format/time";

export function OldRevision() {
  const { revision } = useParams();
  return (
    <LoadedScreen query={usePage()}>
      {(page) => <VersionView key={`${page.id}/${revision ?? ""}`} page={page} />}
    </LoadedScreen>
  );
}

function VersionView({ page }: { page: Page }) {
  const { workspace } = useShell();
  const { revision = "" } = useParams();
  const path = pagePath(workspace.id, page.id);
  const trail = useTrail(page.parentId);
  const query = useQuery(revisionQuery(workspace.id, page.id, revision));
  /** What the page said when someone opened this. Restoring takes the place of that and no other. */
  const [{ revision: current }] = useState(page);
  const isBehind = page.revision !== current;
  // Reloading after Restore replaces the button. The view stays until we open the restored page.
  const navigate = useNavigate();
  const restore = useRestoreRevision(workspace.id, page, revision);
  const button = (
    <PendingButton
      icon={History}
      size="sm"
      pending={restore.isPending}
      onClick={() => {
        restore.mutate(undefined, {
          onSuccess: (restored) => {
            toast.success(`Version ${revision} is back as version ${restored.revision}.`);
            void navigate(path);
          },
          onError: (error) =>
            toast.error(
              codeOf(error) === "changed_elsewhere"
                ? "Someone else just saved a newer version. Look at it before you restore."
                : explain(error),
            ),
        });
      }}
    >
      {isBehind ? `Restore over version ${page.revision}` : "Restore"}
    </PendingButton>
  );
  return (
    <LoadedScreen query={query}>
      {({ number, title, body, ...edit }) => (
        <Screen
          isDocument
          title={title}
          trail={[
            ...trail,
            { label: page.title, to: path },
            { label: "History", to: `${path}/history` },
          ]}
          description={
            <>
              {number === page.revision
                ? "This is the current version."
                : `This is version ${number}, not the current one.`}{" "}
              Saved by <Edit edit={edit} />
            </>
          }
          actions={
            <>
              <LinkButton icon={FileText} to={path} variant="outline" size="sm">
                Current page
              </LinkButton>
              {number === page.revision || isBehind ? null : button}
            </>
          }
        >
          {isBehind && number !== page.revision ? (
            <Newer page={page} number={number}>
              {button}
            </Newer>
          ) : null}
          <PageBody text={body} />
        </Screen>
      )}
    </LoadedScreen>
  );
}

/** Restoring over a version that came meanwhile names it, so one saved after it is never passed over. */
function Newer({ page, number, children }: { page: Page; number: number; children: ReactNode }) {
  const { workspace } = useShell();
  return (
    <Alert>
      <AlertTitle>Someone saved a newer version</AlertTitle>
      <AlertDescription>
        <p className="wrap-anywhere">
          {page.lastEdit.by.name} saved version {page.revision} on {formatInstant(page.lastEdit.at)}
          , after you opened this one. Look at it before you restore version {number}.
        </p>
        <div className="flex flex-wrap gap-2">
          <a
            href={pagePath(workspace.id, page.id)}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open the newer version in a new tab
          </a>
          {children}
        </div>
      </AlertDescription>
    </Alert>
  );
}
