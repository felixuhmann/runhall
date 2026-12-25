import type { ComponentProps } from "react";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";

export const localTimeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The value stays selectable even when the browser lists that zone under another name. */
export function TimeZonePicker({
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof ComboboxInput>, "value" | "onChange"> & {
  value: string;
  onChange: (zone: string) => void;
}) {
  const zones = new Set([value, ...Intl.supportedValuesOf("timeZone")]);
  return (
    <Combobox
      items={[...zones].toSorted((a, b) => a.localeCompare(b))}
      value={value}
      onValueChange={(zone) => {
        if (zone) {
          onChange(zone);
        }
      }}
    >
      <ComboboxInput {...props} />
      <ComboboxContent>
        <ComboboxEmpty>No time zone matches.</ComboboxEmpty>
        <ComboboxList>
          {(zone: string) => (
            <ComboboxItem key={zone} value={zone}>
              {zone}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
