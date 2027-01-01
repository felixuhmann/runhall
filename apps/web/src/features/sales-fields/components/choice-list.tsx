import type { FieldChoice, SalesField } from "@company/shared";
import { Circle } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { OrderedList } from "@/components/common/ordered-list";
import { countRecords } from "@/features/customers/model/names";
import { useChangeSettings } from "@/features/sales-fields/api/mutations";
import type { Values } from "@/features/sales-fields/hooks/use-field-values";
import {
  describeRefusal,
  useIsSalesEditor,
} from "@/features/sales-fields/hooks/use-sales-settings";
import { useShell } from "@/hooks/use-shell";
import { DeleteField } from "./delete-field.tsx";
import type { Asking } from "./field-list.tsx";
import { NameDialog } from "./name-dialog.tsx";

export function ChoiceList({ field, values }: { field: SalesField; values: Values }) {
  const { id: fieldId, kind, choices } = field;
  const canEdit = useIsSalesEditor();
  const { workspace } = useShell();
  const { mutate, isPending, error } = useChangeSettings(workspace.id);
  const [asking, setAsking] = useState<Asking<FieldChoice> | null>(null);
  const usedBy = ({ id }: FieldChoice) => values?.filter((each) => each[fieldId] === id).length;
  const close = () => {
    setAsking(null);
  };
  return (
    <>
      <OrderedList
        label="Choices"
        items={choices}
        isPending={isPending}
        canEdit={canEdit}
        onOrder={(from, to) => {
          mutate({ change: "orderChoices", fieldId, from, to });
        }}
        onRename={(item) => {
          setAsking({ what: "rename", item });
        }}
        onDelete={(item) => {
          setAsking({ what: "delete", item });
        }}
      >
        {(choice) => {
          const count = usedBy(choice);
          return (
            <>
              <Circle aria-hidden className="size-4 shrink-0" />
              <span title={choice.name} className="min-w-0 flex-1 truncate">
                {choice.name}
              </span>
              {count === undefined ? null : (
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {countRecords(kind, count)}
                </span>
              )}
            </>
          );
        }}
      </OrderedList>
      {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
      {asking?.what === "rename" ? (
        <NameDialog
          title="Rename choice"
          description="Whatever has it keeps it."
          start={asking.item.name}
          inputOf={(to) => ({
            change: "renameChoice",
            fieldId,
            id: asking.item.id,
            from: asking.item.name,
            to,
          })}
          onClose={close}
        />
      ) : null}
      {asking?.what === "delete" ? (
        <DeleteField field={field} choice={asking.item} onClose={close} />
      ) : null}
    </>
  );
}

export function NewChoice({ field, onClose }: { field: SalesField; onClose: () => void }) {
  // The same for every try, so that sending again after a lost answer makes one.
  const [id] = useState(() => crypto.randomUUID());
  return (
    <NameDialog
      title="New choice"
      description="It comes last. You can move it afterwards."
      action="Create choice"
      inputOf={(name) => ({ change: "addChoice", fieldId: field.id, id, name })}
      onClose={onClose}
    />
  );
}
