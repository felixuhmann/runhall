import { fieldTypeName } from "@company/shared";
import type { SalesField, SalesKind } from "@company/shared";
import { List } from "lucide-react";
import { useState } from "react";
import { ErrorText } from "@/components/common/feedback";
import { OrderedList } from "@/components/common/ordered-list";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { countRecords, manyCustomers } from "@/features/customers/model/names";
import { useChangeSettings } from "@/features/sales-fields/api/mutations";
import type { Values } from "@/features/sales-fields/hooks/use-field-values";
import {
  describeRefusal,
  useIsSalesEditor,
} from "@/features/sales-fields/hooks/use-sales-settings";
import { FieldIcon } from "@/features/sales-fields/parts/field-icon";
import { useShell } from "@/hooks/use-shell";
import { DeleteField } from "./delete-field.tsx";
import { NameDialog } from "./name-dialog.tsx";

export type Asking<Item> = { what: "rename" | "delete"; item: Item };

export function FieldList({
  kind,
  fields,
  values,
  onOpen,
}: {
  kind: SalesKind;
  fields: Array<SalesField>;
  values: Values;
  onOpen: (id: string) => void;
}) {
  const canEdit = useIsSalesEditor();
  const { workspace } = useShell();
  const { mutate, isPending, error } = useChangeSettings(workspace.id);
  const [asking, setAsking] = useState<Asking<SalesField> | null>(null);
  const usedBy = ({ id }: SalesField) => values?.filter((each) => each[id] !== undefined).length;
  const close = () => {
    setAsking(null);
  };
  if (fields.length === 0) {
    return (
      <p className="border-y py-3 text-sm text-muted-foreground">
        No fields for {manyCustomers[kind]} yet.
      </p>
    );
  }
  return (
    <>
      <OrderedList
        label="Fields"
        items={fields}
        isPending={isPending}
        canEdit={canEdit}
        onOrder={(from, to) => {
          mutate({ change: "orderFields", kind, from, to });
        }}
        onRename={(item) => {
          setAsking({ what: "rename", item });
        }}
        onDelete={(item) => {
          setAsking({ what: "delete", item });
        }}
        more={({ id, type }) =>
          type === "choice" ? (
            <DropdownMenuItem
              onClick={() => {
                onOpen(id);
              }}
            >
              <List />
              Choices
            </DropdownMenuItem>
          ) : null
        }
      >
        {(field) => (
          <>
            <FieldIcon type={field.type} />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span title={field.name} className="min-w-0 truncate sm:w-40">
                {field.name}
              </span>
              <span className="text-muted-foreground sm:w-16">{fieldTypeName[field.type]}</span>
              <span className="flex min-w-0 flex-wrap gap-1">
                {field.choices.map(({ id, name }) => (
                  <Badge key={id} variant="outline" className="max-w-full">
                    <span className="truncate">{name}</span>
                  </Badge>
                ))}
              </span>
            </span>
            {values ? (
              <span className="shrink-0 text-muted-foreground tabular-nums">
                In {usedBy(field)} of {countRecords(kind, values.length)}
              </span>
            ) : null}
          </>
        )}
      </OrderedList>
      {error ? <ErrorText>{describeRefusal(error)}</ErrorText> : null}
      {asking?.what === "rename" ? (
        <NameDialog
          title="Rename field"
          description="Its values stay."
          start={asking.item.name}
          inputOf={(to) => ({
            change: "renameField",
            id: asking.item.id,
            from: asking.item.name,
            to,
          })}
          onClose={close}
        />
      ) : null}
      {asking?.what === "delete" ? (
        <DeleteField field={asking.item} choice={null} onClose={close} />
      ) : null}
    </>
  );
}
