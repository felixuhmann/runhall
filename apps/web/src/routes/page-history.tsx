import { endpoints } from "@company/shared";
import type { Page } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, History as HistoryIcon } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Author, Edit, ThreadLink } from "@/components/author";
import { LinkButton, PendingButton } from "@/components/buttons";
import { Loaded } from "@/components/feedback";
import { Screen } from "@/components/screen";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { call, codeOf } from "@/lib/api";
import { explain, formatInstant } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { pageQuery, revisionQuery, revisionsQuery, useChange } from "@/lib/queries";
import { PageBody, usePage, useTrail } from "@/routes/page";
import { LoadedScreen, useShell } from "@/routes/shell";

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
  return (
    <LoadedScreen query={usePage()} workspace={workspace}>
      {(page) => <VersionView page={page} />}
    </LoadedScreen>
  );
}

function VersionView({ page }: { page: Page }) {
  const { workspace } = useShell();
  const { revision = "" } = useParams();
  const path = pagePath(workspace.id, page.id);
  const trail = useTrail(page.parentId);
  const query = useQuery(revisionQuery(workspace.id, page.id, revision));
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
              {number === page.revision ? null : <Restore page={page} number={number} />}
            </>
          }
        >
          <PageBody text={body} />
        </Screen>
      )}
    </LoadedScreen>
  );
}

function Restore({ page, number }: { page: Page; number: number }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const navigate = useNavigate();
  const target = { workspaceId: workspace.id, pageId: page.id };
  const restore = useChange(workspace.id, () =>
    call(
      endpoints.restoreRevision,
      { ...target, revision: String(number) },
      { baseRevision: page.revision },
    ),
  );
  return (
    <PendingButton
      icon={HistoryIcon}
      size="sm"
      pending={restore.isPending}
      onClick={() => {
        restore.mutate(undefined, {
          onSuccess: (restored) => {
            client.setQueryData(pageQuery(workspace.id, page.id).queryKey, restored);
            toast.success(`Version ${number} is back as version ${restored.revision}.`);
            void navigate(pagePath(workspace.id, page.id));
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
      Restore
    </PendingButton>
  );
}
