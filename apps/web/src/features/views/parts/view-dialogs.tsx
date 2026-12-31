import { renameViewInput } from "@company/shared";
import type { KeptView, SavedView } from "@company/shared";
import { BookmarkPlus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { TextDialog } from "@/components/common/text-dialog";
import { useCreateView, useRenameView } from "@/features/views/api/mutations";
import { viewKinds } from "@/features/views/model/kinds";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

const readName = (name: string) => renameViewInput.shape.name.safeParse(name);

/** Saves a list as it was when someone asked for it, and opens what became of it. */
export function SaveViewDialog({ kept, onClose }: { kept: KeptView; onClose: () => void }) {
  const { path, mine } = viewKinds[kept.kind];
  const { workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [refusal, setRefusal] = useState<string | null>(null);
  const { mutateAsync, isPending } = useCreateView(workspace.id);
  return (
    <TextDialog
      title="Save view"
      description={`Everyone in this workspace can open and change it. “Me” and “${mine}” mean whoever looks.`}
      label="Name"
      start=""
      icon={BookmarkPlus}
      action="Save view"
      read={readName}
      edit={{
        isPending,
        refusal,
        forget: () => {
          setRefusal(null);
        },
      }}
      save={async (name) => {
        try {
          const made = await mutateAsync({ ...kept, id, name });
          if (made.name === name) {
            return { isSaved: true };
          }
          setId(crypto.randomUUID());
          setRefusal(
            `An earlier try already saved “${made.name}”, before you changed the name. Save view adds this one too.`,
          );
        } catch (error) {
          setRefusal(explain(error));
        }
        return { isSaved: false, now: null };
      }}
      onSaved={() => void navigate(path(workspace.id, id))}
      onClose={onClose}
    />
  );
}

export function RenameDialog({
  view: { id, name },
  onClose,
}: {
  view: SavedView;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const rename = useRenameView(workspace.id, id);
  return (
    <TextDialog
      title="Rename view"
      description="Everyone in this workspace sees the new name."
      label="Name"
      start={name}
      read={readName}
      edit={{
        isPending: rename.isPending,
        refusal: rename.error && explain(rename.error),
        forget: rename.reset,
      }}
      save={(next) =>
        rename.mutateAsync({ name: next }).then(
          () => ({ isSaved: true }),
          () => ({ isSaved: false, now: null }),
        )
      }
      onClose={onClose}
    />
  );
}
