import { createDealInput } from "@company/shared";
import type { Deal } from "@company/shared";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Markdown } from "@/features/editor/parts/markdown";
import { TextDialog } from "@/components/common/text-dialog";
import { Button } from "@/components/ui/button";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";
import { savesText } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";

/** The name and the description of a deal, each with a dialog to change it. */
export function DealText({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { name, description } = deal;
  const edit = useDealEdit(deal);
  const [open, setOpen] = useState<"name" | "description" | null>(null);
  const close = () => {
    setOpen(null);
  };
  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 text-3xl font-semibold tracking-tight wrap-anywhere">{name}</p>
        <Button
          variant="ghost"
          size="icon-sm"
          className="mt-1"
          aria-label="Edit name"
          title="Edit name"
          onClick={() => {
            setOpen("name");
          }}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
      {description ? (
        <div className="page-text">
          <Markdown workspaceId={workspace.id} text={description} />
        </div>
      ) : null}
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5"
          onClick={() => {
            setOpen("description");
          }}
        >
          {description ? (
            <Pencil aria-hidden data-icon="inline-start" />
          ) : (
            <Plus aria-hidden data-icon="inline-start" />
          )}
          {description ? "Edit description" : "Add description"}
        </Button>
      </div>
      {open === "name" ? (
        <TextDialog
          title="Name of the deal"
          description="Everyone in the workspace sees it."
          label="Name"
          start={name}
          read={(text) => createDealInput.shape.name.safeParse(text)}
          edit={edit}
          save={savesText(
            (to: string, from) => edit.send({ property: "name", from, to }),
            (now) => now.name,
          )}
          onClose={close}
        />
      ) : null}
      {open === "description" ? (
        <TextDialog
          isLong
          title="Description"
          description="What they need, and what you offer. You can format it with Markdown."
          label="Description"
          start={description}
          read={(text) => createDealInput.shape.description.safeParse(text)}
          edit={edit}
          save={savesText(
            (to: string, from) => edit.send({ property: "description", from, to }),
            (now) => now.description,
          )}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
