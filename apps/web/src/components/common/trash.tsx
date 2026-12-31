import { TRASH_DAYS } from "@company/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { Trash2, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { EmptyState, Loaded, Loading, Unavailable } from "@/components/common/feedback";
import { Heading } from "@/components/common/heading";
import { Screen } from "@/components/common/screen";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** Brings something back from Trash. */
export const RestoreButton = <Restored,>({
  name,
  success,
  restore,
  isSmall = false,
  onRestored,
}: {
  name: string;
  /** What to say once it is back. */
  success: string;
  restore: { isPending: boolean; mutateAsync: () => Promise<Restored> };
  isSmall?: boolean;
  onRestored?: (() => void) | undefined;
}) => (
  <PendingButton
    icon={Undo2}
    variant={isSmall ? "outline" : "default"}
    size={isSmall ? "sm" : "default"}
    aria-label={`Restore ${name}`}
    pending={restore.isPending}
    onClick={() => {
      // Not `mutate`, whose callbacks end with this button.
      toast.promise(restore.mutateAsync().then(onRestored), { success, error: explain });
    }}
  >
    Restore
  </PendingButton>
);

/** The screen of something that cannot be opened. What is in Trash can come back. */
export function InTrash<It>({
  query: { data, isPending },
  isIt,
  children,
}: {
  /** All that is in Trash. */
  query: Pick<UseQueryResult<Array<It>>, "data" | "isPending">;
  isIt: (item: It) => boolean;
  children: (item: It) => { name: string; body: string; restore: ReactNode };
}) {
  const { workspace } = useShell();
  const found = data?.find(isIt);
  const shown = found === undefined ? null : children(found);
  return (
    <Screen>
      {shown ? (
        <EmptyState
          icon={Trash2}
          title={<Heading title={`${shown.name} is in Trash`} />}
          body={shown.body}
        >
          {shown.restore}
        </EmptyState>
      ) : isPending ? (
        <Loading />
      ) : (
        <Unavailable workspace={workspace} />
      )}
    </Screen>
  );
}

/** What is in Trash, how long it stays there, and what can be done with it. */
export function TrashList<It extends { id: string; daysLeft: number }>({
  query,
  what,
  stays = "",
  columns,
  cells,
  actions,
}: {
  query: UseQueryResult<Array<It>>;
  /** Such as Pages. */
  what: string;
  /** What is not deleted with them, as a sentence. */
  stays?: string;
  columns: Array<string>;
  /** One cell for each column. */
  cells: (item: It) => ReactNode;
  actions: (item: It) => ReactNode;
}) {
  const lifetime = `${what} are deleted for good ${TRASH_DAYS} days after they were moved here.${stays && ` ${stays}`}`;
  return (
    <Loaded query={query}>
      {(items) =>
        items.length > 0 ? (
          <>
            <p className="text-sm text-muted-foreground">{lifetime}</p>
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((name) => (
                    <TableHead key={name}>{name}</TableHead>
                  ))}
                  <TableHead>Time left</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    {cells(item)}
                    <TableCell>
                      {item.daysLeft === 1 ? "1 day" : `${item.daysLeft} days`} left
                    </TableCell>
                    <TableCell className="text-right">{actions(item)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        ) : (
          <EmptyState icon={Trash2} title="Trash is empty" body={lifetime} />
        )
      }
    </Loaded>
  );
}
