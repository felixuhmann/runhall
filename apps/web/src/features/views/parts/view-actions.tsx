import type { KeptView, SavedView } from "@company/shared";
import {
  Bookmark,
  BookmarkPlus,
  Check,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { Words } from "@/components/common/choose";
import { Confirm } from "@/components/common/confirm";
import { ErrorText } from "@/components/common/feedback";
import { IconButton } from "@/components/common/icon-button";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDeleteView, useUpdateView } from "@/features/views/api/mutations";
import { viewKinds } from "@/features/views/model/kinds";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { RenameDialog, SaveViewDialog } from "./view-dialogs.tsx";

interface Listed {
  address: { saved: string | null; edit: number | null };
  savedView: SavedView | undefined;
  keep: () => KeptView;
  reset: () => void;
  finishUpdate: (revision: number) => void;
}
/** Keeps the list as a view, or changes the one that is open for everyone. */
export function ViewActions({ list }: { list: Listed }) {
  const { address, savedView } = list;
  const [saving, setSaving] = useState<KeptView | null>(null);
  const save = () => {
    setSaving(list.keep());
  };
  return (
    <>
      {savedView ? (
        <SavedViewActions
          // An error goes with the changes it was about.
          key={String(address.edit === null)}
          view={savedView}
          list={list}
          onSave={save}
        />
      ) : (
        <>
          <Button variant="ghost" size="sm" onClick={save}>
            <Bookmark aria-hidden data-icon="inline-start" />
            <Words>{address.saved === null ? "Save view" : "Save as new view"}</Words>
          </Button>
          {address.saved === null ? null : (
            <span className="text-sm text-muted-foreground">Someone deleted this view.</span>
          )}
        </>
      )}
      {saving ? (
        <SaveViewDialog
          kept={saving}
          onClose={() => {
            setSaving(null);
          }}
        />
      ) : null}
    </>
  );
}

function SavedViewActions({
  view,
  list: { address, keep, reset, finishUpdate },
  onSave,
}: {
  view: SavedView;
  list: Listed;
  onSave: () => void;
}) {
  const { workspace } = useShell();
  const update = useUpdateView(workspace.id, view.id);
  const { edit } = address;
  return (
    <>
      <ViewMenu view={view} onSave={onSave} />
      {edit === null ? null : (
        <>
          <PendingButton
            icon={Check}
            size="sm"
            title="Everyone sees the view as you changed it"
            pending={update.isPending}
            onClick={() => {
              update.mutate(
                { ...keep(), revision: edit },
                {
                  onSuccess: ({ revision }) => {
                    finishUpdate(revision);
                    toast.success("Everyone sees the view like this now.");
                  },
                },
              );
            }}
          >
            Update view
          </PendingButton>
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw aria-hidden data-icon="inline-start" />
            Reset
          </Button>
        </>
      )}
      {update.error ? (
        <div className="order-last w-full">
          <ErrorText>
            {codeOf(update.error) === "changed_elsewhere"
              ? "Someone else changed this view since. Reset to see it, or save yours as a new view."
              : explain(update.error)}
          </ErrorText>
        </div>
      ) : null}
    </>
  );
}

/** Saves a copy of the view, renames it or deletes it. */
function ViewMenu({ view, onSave }: { view: SavedView; onSave: () => void }) {
  const { path, stay } = viewKinds[view.kind];
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"rename" | "delete" | null>(null);
  const remove = useDeleteView(workspace.id, view.id);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<IconButton label="View actions" />}>
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-48">
          <DropdownMenuItem onClick={onSave}>
            <BookmarkPlus />
            Save as new view
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setOpen("rename");
            }}
          >
            <Pencil />
            Rename view
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              setOpen("delete");
            }}
          >
            <Trash2 />
            Delete view
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {open === "rename" ? (
        <RenameDialog
          view={view}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
      <Confirm
        isOpen={open === "delete"}
        onOpenChange={(isOpen) => {
          setOpen(isOpen ? "delete" : null);
        }}
        icon={Trash2}
        title={`Delete the view ${view.name}?`}
        body={`It goes away for everyone, and this cannot be undone. ${stay}`}
        action="Delete view"
        mutation={remove}
        onDone={() => void navigate(path(workspace.id), { replace: true })}
      />
    </>
  );
}
