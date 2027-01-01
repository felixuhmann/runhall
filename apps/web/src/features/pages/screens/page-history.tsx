import type { Page } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Loaded } from "@/components/common/feedback";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Screen } from "@/components/common/screen";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { revisionsQuery } from "@/features/pages/api/queries";
import { usePage, useTrail } from "@/features/pages/hooks/use-page";
import { pagePath } from "@/features/pages/model/address";
import { Author, ThreadLink } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

export function History() {
  return <LoadedScreen query={usePage()}>{(page) => <VersionList page={page} />}</LoadedScreen>;
}

function VersionList({ page }: { page: Page }) {
  const { workspace } = useShell();
  const path = pagePath(workspace.id, page.id);
  const trail = useTrail(page.parentId);
  const query = useQuery(revisionsQuery(workspace.id, page.id));
  return (
    <Screen title="History" trail={[...trail, { label: page.title, to: path }]}>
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
