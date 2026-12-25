import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Link, useParams } from "react-router";
import { LinkButton } from "@/components/buttons";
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
import { formatInstant } from "@/lib/messages";
import { pagePath } from "@/lib/pages";
import { revisionQuery, revisionsQuery } from "@/lib/queries";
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
              {revisions.map(({ number, title, by, at }, index) => (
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
                  <TableCell className="max-w-48 truncate">{by}</TableCell>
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
      {({ number, title, body, by, at }) => (
        <Screen
          isDocument
          title={title}
          workspace={workspace.name}
          trail={[
            ...trail,
            { label: page.title, to: path },
            { label: "History", to: `${path}/history` },
          ]}
          description={`${
            number === page.revision
              ? "This is the current version."
              : `This is version ${number}, not the current one.`
          } Saved by ${by}, ${formatInstant(at)}.`}
          actions={
            <LinkButton icon={FileText} to={path} variant="outline" size="sm">
              Open the current page
            </LinkButton>
          }
        >
          <PageBody text={body} />
        </Screen>
      )}
    </LoadedScreen>
  );
}
