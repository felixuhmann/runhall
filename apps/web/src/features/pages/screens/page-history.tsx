import { endpoints } from "@company/shared";
import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { FileText, History as HistoryIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Loaded } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { usePage, useTrail } from "@/features/pages/hooks/use-page";
import { pagePath } from "@/features/pages/model/pages";
import { PageBody } from "@/features/pages/parts/page-body";
import { Author, Edit, ThreadLink } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api/call";
import { explain, formatInstant } from "@/lib/messages";
import { revisionQuery, revisionsQuery, useChange } from "@/lib/queries";

export function History() {
  const { workspace } = useShell();
  return (
    <LoadedScreen query={usePage()} workspace={workspace}>
      {(page) => <VersionList page={page} />}
    </LoadedScreen>
  );
}

function VersionList({ page }: { page: Page }) {
  const { workspace } = useShell();
  const path = pagePath(workspace.id, page.id);
  const trail = useTrail(page.parentId);
  const query = useQuery(revisionsQuery(workspace.id, page.id));
  return (
    <Screen
      title="History"
      workspace={workspace.name}
      trail={[...trail, { label: page.title, to: path }]}
    >
      <Loaded query={query}>
        {(revisions) => (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Saved by</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {revisions.map(({ number, title, by, at, thread }, index) => (
                <TableRow key={number}>
                  <TableCell>
                    <Link
                      to={index === 0 ? path : `${path}/history/${number}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      Version {number}
                    </Link>{" "}
                    {index === 0 ? <Badge variant="secondary">Current</Badge> : null}
                  </TableCell>
                  <TableCell className="max-w-64 truncate">{title}</TableCell>
                  <TableCell>
                    <div className="flex max-w-64 gap-2">
                      <span className="truncate">
                        <Author by={by} />
                      </span>
                      <ThreadLink thread={thread} />
                    </div>
                  </TableCell>
                  <TableCell>{formatInstant(at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Loaded>
    </Screen>
  );
}

export function OldRevision() {
  const { workspace } = useShell();
  const { revision } = useParams();
  return (
    <LoadedScreen query={usePage()} workspace={workspace}>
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
  const restore = useChange(workspace.id, () =>
    call(
      endpoints.restoreRevision,
      { workspaceId: workspace.id, pageId: page.id, revision },
      { baseRevision: page.revision },
    ),
  );
  const button = (
    <PendingButton
      icon={HistoryIcon}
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
    <LoadedScreen query={query} workspace={workspace}>
      {({ number, title, body, ...edit }) => (
        <Screen
          isDocument
          title={title}
          workspace={workspace.name}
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
