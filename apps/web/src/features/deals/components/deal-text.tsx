import { createDealInput } from "@company/shared";
import type { Deal } from "@company/shared";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { QuietButton } from "@/components/common/buttons";
import { TextDialog } from "@/components/common/text-dialog";
import { EditableName } from "@/components/common/title";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";
import { Markdown } from "@/features/editor/parts/markdown";
import { savesText } from "@/hooks/use-edit";
import { useShell } from "@/hooks/use-shell";

/** The name and the description of a deal, each with a dialog to change it. */
export function DealText({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { name, description } = deal;
  const edit = useDealEdit(deal);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-3">
      <EditableName
        name={name}
        edit={edit}
        dialog={{
          title: "Name of the deal",
          description: "Everyone in the workspace sees it.",
          read: (text) => createDealInput.shape.name.safeParse(text),
          save: savesText(
            (to: string, from) => edit.send({ property: "name", from, to }),
            (now) => now.name,
          ),
        }}
      />
      {description ? (
        <div className="page-text">
          <Markdown workspaceId={workspace.id} text={description} />
        </div>
      ) : null}
      <div>
        <QuietButton
          icon={description ? Pencil : Plus}
          onClick={() => {
            setIsOpen(true);
          }}
        >
          {description ? "Edit description" : "Add description"}
        </QuietButton>
      </div>
      {isOpen ? (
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
          onClose={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
