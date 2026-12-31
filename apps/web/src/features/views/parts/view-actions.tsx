import { endpoints, renameViewInput } from "@company/shared";
import type {
  CreateViewInput,
  KeptView,
  SavedView,
  UpdateViewInput,
  ViewKind,
  Workspace,
} from "@company/shared";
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
import { TextDialog } from "@/components/common/text-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dealsPath } from "@/features/deals/model/deals";
import { issuesPath } from "@/features/issues/model/issues";
import { useListChange } from "@/features/labels/api/mutations";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

const readName = (name: string) => renameViewInput.shape.name.safeParse(name);

const kinds: Record<
  ViewKind,
  { path: (workspaceId: Workspace["id"], saved?: string) => string; mine: string; stay: string }
> = {
  issue: {
    path: (workspaceId, saved) => issuesPath(workspaceId, saved ? { saved } : {}),
    mine: "My issues",
    stay: "The issues in it stay as they are.",
  },
  deal: {
    path: (workspaceId, saved) => dealsPath(workspaceId, saved ? { saved } : {}),
    mine: "My deals",
    stay: "The deals in it stay as they are.",
  },
};

/** Saves a list as it was when someone asked for it, and opens what became of it. */
export function SaveViewDialog({ kept, onClose }: { kept: KeptView; onClose: () => void }) {
  const { path, mine } = kinds[kept.kind];
  const { workspace } = useShell();
  const navigate = useNavigate();
  // The same for every try, so that sending again after a lost answer makes one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [refusal, setRefusal] = useState<string | null>(null);
  const { mutateAsync, isPending } = useListChange(workspace.id, (input: CreateViewInput) =>
    call(endpoints.createView, { workspaceId: workspace.id }, input),
  );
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

function RenameDialog({ view: { id, name }, onClose }: { view: SavedView; onClose: () => void }) {
  const { workspace } = useShell();
  const rename = useListChange(workspace.id, (input: { name: string }) =>
    call(endpoints.renameView, { workspaceId: workspace.id, viewId: id }, input),
  );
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

interface Listed {
  address: { saved: string | null; edit: number | null };
  savedView: SavedView | undefined;
  keep: () => KeptView;
  reset: () => void;
  finishUpdate: (revision: number) => void;
}
/** Keeps the list as a view, or changes the one that is open for everyone. */
export function ViewActions({ list, onSave }: { list: Listed; onSave: () => void }) {
  const { address, savedView } = list;
  if (savedView) {
    // An error goes with the changes it was about.
    const key = String(address.edit === null);
    return <SavedViewActions key={key} view={savedView} list={list} onSave={onSave} />;
  }
  return (
    <>
      <Button variant="ghost" size="sm" onClick={onSave}>
        <Bookmark aria-hidden data-icon="inline-start" />
        <Words>{address.saved === null ? "Save view" : "Save as new view"}</Words>
      </Button>
      {address.saved === null ? null : (
        <span className="text-sm text-muted-foreground">Someone deleted this view.</span>
      )}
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
  const { path, stay } = kinds[view.kind];
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [open, setOpen] = useState<"rename" | "delete" | null>(null);
  const target = { workspaceId: workspace.id, viewId: view.id };
  const update = useListChange(workspace.id, (input: UpdateViewInput) =>
    call(endpoints.updateView, target, input),
  );
  const remove = useListChange<null, void>(workspace.id, () =>
    call(endpoints.deleteView, target, null),
  );
  const { edit } = address;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="View actions" />}
        >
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
