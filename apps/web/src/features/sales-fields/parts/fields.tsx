import { valueIn } from "@company/shared";
import type { ChangeFieldInput, FieldValue, FieldValues, SalesField } from "@company/shared";
import { cn } from "cn";
import { Circle, CircleDashed } from "lucide-react";
import type { ReactNode } from "react";
import { TableCell, TableHead } from "@/components/ui/table";
import { TypedPicker } from "@/features/customers/parts/pickers";
import { FieldIcon } from "@/features/deals/parts/icons";
import { DayPicker, Picker } from "@/features/issues/parts/pickers";
import type { PickerProps } from "@/features/issues/parts/pickers";
import { NO_FIELD_VALUE, valueOf, writeValue } from "@/features/sales-fields/model/fields";

type Props = PickerProps<FieldValue | null> & { field: SalesField };

/** Asks for the value of a field in the way of its type. */
function FieldPicker({ field, value, ...props }: Props) {
  const { name, type, choices } = field;
  if (type === "choice") {
    return (
      <Picker
        {...props}
        label={name}
        value={choices.find(({ id }) => id === value)?.id ?? null}
        options={[
          { value: null, label: NO_FIELD_VALUE, icon: <CircleDashed aria-hidden /> },
          ...choices.map((choice) => ({
            value: choice.id,
            label: choice.name,
            icon: <Circle aria-hidden />,
          })),
        ]}
      />
    );
  }
  if (type === "date") {
    return (
      <DayPicker
        {...props}
        label={name}
        question={name}
        none={NO_FIELD_VALUE}
        value={value === null ? null : String(value)}
      />
    );
  }
  return (
    <TypedPicker<FieldValue>
      {...props}
      label={name}
      question={name}
      icon={<FieldIcon type={type} />}
      action={`Set ${type}`}
      value={value}
      show={(it) => writeValue(type, it)}
      start={String}
      read={(text) => {
        if (type === "text" && !text.trim()) {
          return { value: null };
        }
        // A number that the browser cannot read is empty here.
        const typed = type === "text" ? text : text === "" ? null : Number(text);
        const { data, error } = valueIn(field).safeParse(typed);
        return error ? { problem: error.issues[0]?.message } : { value: data };
      }}
      input={type === "number" ? { type: "number", step: "any" } : {}}
      isLong={type === "text"}
    />
  );
}

/** What a row of the properties needs for a field. */
export const rowOf = (field: SalesField, values: FieldValues) => ({
  label: field.name,
  value: values[field.id] ?? null,
  change: (from: FieldValue | null, to: FieldValue | null): ChangeFieldInput => ({
    property: "field",
    fieldId: field.id,
    from,
    to,
  }),
  children: (props: PickerProps<FieldValue | null>) => <FieldPicker {...props} field={field} />,
});

/** The wider a table is, the more of its fields get a column. The others stand below the name. */
const BELOW = ["@5xl:hidden", "@6xl:hidden", "@7xl:hidden"];
export const FieldHeads = ({
  fields,
  isInset = false,
}: {
  fields: Array<SalesField>;
  /** Above values that are buttons. */
  isInset?: boolean;
}) =>
  fields.map(({ id, name }, index) => (
    <TableHead
      key={id}
      className={cn(
        "max-w-40",
        index === 0 && "hidden @5xl:table-cell",
        index === 1 && "hidden @6xl:table-cell",
        index === 2 && "hidden @7xl:table-cell",
      )}
    >
      <span title={name} className={cn("block truncate", isInset && "pl-3")}>
        {name}
      </span>
    </TableHead>
  ));
export const FieldCells = ({
  fields,
  children,
}: {
  fields: Array<SalesField>;
  children: (field: SalesField) => ReactNode;
}) =>
  fields.map((field, index) => (
    <TableCell
      key={field.id}
      className={cn(
        "max-w-40 min-w-28",
        index === 0 && "hidden @5xl:table-cell",
        index === 1 && "hidden @6xl:table-cell",
        index === 2 && "hidden @7xl:table-cell",
      )}
    >
      {children(field)}
    </TableCell>
  ));
export const FieldText = ({ field, values }: { field: SalesField; values: FieldValues }) => {
  const text = valueOf(field, values);
  return (
    <span title={text ?? undefined} className="block truncate tabular-nums">
      {text ?? "–"}
    </span>
  );
};
/** Changes a value right in its cell. */
export const FieldCell = ({
  field,
  values,
  onChange,
}: {
  field: SalesField;
  values: FieldValues;
  onChange: (input: ChangeFieldInput) => void;
}) => {
  const { value, change } = rowOf(field, values);
  return (
    <FieldPicker
      isPlain
      field={field}
      value={value}
      onChange={(to, from) => {
        onChange(change(from, to));
      }}
    />
  );
};
export const FieldsBelow = ({
  fields,
  values,
  className,
}: {
  fields: Array<SalesField>;
  values: FieldValues;
  className?: string;
}) => (
  <p className={cn("flex flex-wrap gap-x-3 text-xs text-muted-foreground", className)}>
    {fields.map((field, index) => {
      const text = valueOf(field, values);
      return text === null ? null : (
        <span
          key={field.id}
          className={cn("line-clamp-2 wrap-anywhere whitespace-normal", BELOW[index])}
        >
          {field.name}: {text}
        </span>
      );
    })}
  </p>
);
