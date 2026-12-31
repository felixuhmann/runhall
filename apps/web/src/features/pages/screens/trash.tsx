import type { TrashedPage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Screen } from "@/components/common/screen";
import { RestoreButton, TrashList } from "@/components/common/trash";
import { TableCell } from "@/components/ui/table";
import { useRestorePage } from "@/features/pages/api/mutations";
import { trashQuery } from "@/features/pages/api/queries";
import { useShell } from "@/hooks/use-shell";

export function Trash() {
  const { workspace } = useShell();
  return (
    <Screen title="Trash">
      <TrashList
        query={useQuery(trashQuery(workspace.id))}
        what="Pages"
        columns={["Page"]}
        cells={({ title }) => <TableCell className="max-w-96 truncate">{title}</TableCell>}
        actions={(page) => <RestorePage page={page} />}
      />
    </Screen>
  );
}

function RestorePage({ page: { id, title } }: { page: TrashedPage }) {
  const { workspace } = useShell();
  return (
    <RestoreButton
      isSmall
      name={title}
      success={`${title} is back in the page list.`}
      restore={useRestorePage(workspace.id, id)}
    />
  );
}
