import { valueIn } from "@company/shared";
import type { FieldFilter, FieldValue, SalesField } from "@company/shared";
import { ListFilter } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Chip, FilterChoices } from "@/components/common/filters";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FieldIcon } from "@/features/deals/parts/icons";
import { NO_FIELD_VALUE, filterInWords, withFilter } from "@/features/sales-fields/model/fields";

/** The filter of these fields, in parts for a toolbar: what stands in its menu, its chips and the dialog it opens. */
export function useFieldFilters(
  fields: Array<SalesField>,
  filters: Array<FieldFilter>,
  onChange: (filters: Array<FieldFilter>) => void,
): Record<"choices" | "chips" | "dialog", ReactNode> {
  const [asking, setAsking] = useState<SalesField | null>(null);
  const filterOf = (id: string) => filters.find(({ fieldId }) => fieldId === id);
  const chosenIn = (id: string) => {
    const filter = filterOf(id);
    return filter?.by === "choice" ? filter.choices : [];
  };
  return {
    choices: fields.map((field) => {
      const { id, name, type, choices } = field;
      return type === "choice" ? (
        <FilterChoices
          key={id}
          fields={[
            {
              field: id,
              name,
              icon: <FieldIcon type={type} />,
              choices: [
                { value: "none", name: NO_FIELD_VALUE },
                ...choices.map((choice) => ({ value: choice.id, name: choice.name })),
              ],
              gone: "",
            },
          ]}
          values={{ [id]: chosenIn(id) }}
          onChange={(_, chosen) => {
            const next = { by: "choice" as const, fieldId: id, choices: chosen };
            onChange(withFilter(filters, id, chosen.length > 0 ? next : null));
          }}
        />
      ) : (
        <DropdownMenuItem
          key={id}
          onClick={() => {
            setAsking(field);
          }}
        >
          <FieldIcon type={type} />
          <span className="truncate">{name}…</span>
        </DropdownMenuItem>
      );
    }),
    chips: filters.map((filter) => {
      const { fieldId } = filter;
      const field = fields.find(({ id }) => id === fieldId);
      return (
        <Chip
          key={fieldId}
          words={filterInWords(filter, field)}
          removes={`Remove filter ${field?.name ?? "Deleted field"}`}
          onRemove={() => {
            onChange(withFilter(filters, fieldId, null));
          }}
        />
      );
    }),
    dialog: asking ? (
      <FieldFilterDialog
        field={asking}
        filter={filterOf(asking.id)}
        onSave={(next) => {
          onChange(withFilter(filters, asking.id, next));
        }}
        onClose={() => {
          setAsking(null);
        }}
      />
    ) : null,
  };
}

function FieldFilterDialog({
  field,
  filter,
  onSave,
  onClose,
}: {
  field: SalesField;
  filter: FieldFilter | undefined;
  onSave: (filter: FieldFilter | null) => void;
  onClose: () => void;
}) {
  const { id: fieldId, name, type } = field;
  const range = filter?.by === "range" ? filter : null;
  const [from, setFrom] = useState(String(range?.from ?? ""));
  const [to, setTo] = useState(String(range?.to ?? ""));
  const [words, setWords] = useState(filter?.by === "words" ? filter.words : "");
  const [isNone, setIsNone] = useState(filter?.by === "none");
  const noneId = useId();
  /** Null for nothing, and also for what the browser could not read. */
  const read = (text: string): FieldValue | null =>
    text === ""
      ? null
      : (valueIn(field).safeParse(type === "number" ? Number(text) : text).data ?? null);
  const next = (): FieldFilter | null => {
    if (isNone) {
      return { by: "none", fieldId };
    }
    if (type === "text") {
      return words.trim() ? { by: "words", fieldId, words: words.trim() } : null;
    }
    const ends = { from: read(from), to: read(to) };
    return ends.from === null && ends.to === null ? null : { by: "range", fieldId, ...ends };
  };
  const ask = (label: string, value: string, set: (text: string) => void) => (
    <FormField label={label}>
      {(control) => (
        <Input
          {...control}
          {...(type === "number" ? { type, step: "any" } : { type })}
          disabled={isNone}
          autoComplete="off"
          value={value}
          onChange={({ target }) => {
            set(target.value);
          }}
        />
      )}
    </FormField>
  );
  return (
    <FormDialog onClose={onClose}>
      <DialogHeader>
        <DialogTitle className="wrap-anywhere">Filter by {name}</DialogTitle>
        <DialogDescription>
          {type === "text" ? "Every word has to be in it." : "One of the two is enough."}
        </DialogDescription>
      </DialogHeader>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(next());
          onClose();
        }}
      >
        {type === "text" ? (
          ask("Contains", words, setWords)
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {ask("From", from, setFrom)}
            {ask("To", to, setTo)}
          </div>
        )}
        <label htmlFor={noneId} className="flex items-center gap-2 text-sm">
          <Checkbox id={noneId} checked={isNone} onCheckedChange={setIsNone} />
          Only those without a value
        </label>
        <DialogFooter>
          <CancelButton isSaving={false} />
          <Button type="submit">
            <ListFilter aria-hidden data-icon="inline-start" />
            Filter
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  );
}
