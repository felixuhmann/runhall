import { createViewInput, endpoints, viewSettings } from "@company/shared";
import type { CreateViewInput, SavedView, UpdateViewInput, ViewSettings } from "@company/shared";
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
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { ErrorText } from "@/components/feedback";
import { Words } from "@/components/issues/toolbar";
import { TextDialog } from "@/components/projects/text-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ShownIssues } from "@/hooks/use-issue-list";
import { useShell } from "@/hooks/use-shell";
import { call, codeOf } from "@/lib/api";
import { issuesPath } from "@/lib/issues";
import { explain } from "@/lib/messages";
import { useListChange } from "@/lib/queries";

const readName = (name: string) => createViewInput.shape.name.safeParse(name);

/** Saves a list as it was when someone asked for it, and opens what became of it. */
export function SaveViewDialog({
  settings,
  onClose,
}: {
  settings: ViewSettings;
  onClose: () => void;
}) {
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
      description="Everyone in this workspace can open and change it. “Me” and “My issues” mean whoever looks."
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
          const made = await mutateAsync({ id, name, settings });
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
      onSaved={() => void navigate(issuesPath(workspace.id, { saved: id }))}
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

/** Keeps the list as a view, or changes the one that is open for everyone. */
export function ViewActions({ list, onSave }: { list: ShownIssues; onSave: () => void }) {
  const { address, savedView } = list;
  if (savedView) {
    return <SavedViewActions view={savedView} list={list} onSave={onSave} />;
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
  list: { address, reset, finishUpdate },
  onSave,
}: {
  view: SavedView;
  list: ShownIssues;
  onSave: () => void;
}) {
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
              const settings = viewSettings.parse(address);
              update.mutate(
                { settings, revision: edit },
                {
                  onSuccess: ({ revision }) => {
                    finishUpdate(settings, revision);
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
        body="It goes away for everyone, and this cannot be undone. The issues in it stay as they are."
        action="Delete view"
        mutation={remove}
        onDone={() => void navigate(issuesPath(workspace.id), { replace: true })}
      />
    </>
  );
}
