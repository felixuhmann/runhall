import { endpoints, TRASH_DAYS } from "@company/shared";
import type { TrashedPage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { Loaded } from "@/components/feedback";
import { Screen } from "@/components/screen";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { trashQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

const lifetime = `Pages are deleted for good ${TRASH_DAYS} days after they were moved here.`;

export function Trash() {
  const { workspace } = useShell();
  return (
    <Screen title="Trash" workspace={workspace.name}>
      <Loaded query={useQuery(trashQuery(workspace.id))}>
        {(pages) =>
          pages.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{lifetime}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Page</TableHead>
                    <TableHead>Time left</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pages.map((page) => (
                    <TrashRow key={page.id} page={page} />
                  ))}
                </TableBody>
              </Table>
            </>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Trash2 aria-hidden />
                </EmptyMedia>
                <EmptyTitle>Trash is empty</EmptyTitle>
                <EmptyDescription>{lifetime}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        }
      </Loaded>
    </Screen>
  );
}

function TrashRow({ page: { id: pageId, title, daysLeft } }: { page: TrashedPage }) {
  const { workspace } = useShell();
  const restore = useChange(workspace.id, () =>
    call(endpoints.restorePage, { workspaceId: workspace.id, pageId }, null),
  );
  return (
    <TableRow>
      <TableCell className="max-w-96 truncate">{title}</TableCell>
      <TableCell>{daysLeft === 1 ? "1 day" : `${daysLeft} days`} left</TableCell>
      <TableCell className="text-right">
        <PendingButton
          icon={Undo2}
          variant="outline"
          size="sm"
          aria-label={`Restore ${title}`}
          pending={restore.isPending}
          onClick={() => {
            // Not `mutate`, whose callbacks end with this row.
            toast.promise(restore.mutateAsync(), {
              success: `${title} is back in the page list.`,
              error: explain,
            });
          }}
        >
          Restore
        </PendingButton>
      </TableCell>
    </TableRow>
  );
}
