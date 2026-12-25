import type { ComponentProps } from "react";
import { Select } from "@/components/ui/field";

export const localTimeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** `current` stays selectable even when the browser lists that zone under another name. */
export function TimeZoneSelect({
  current,
  ...props
}: ComponentProps<typeof Select> & { current: string }) {
  const zones = new Set([current, ...Intl.supportedValuesOf("timeZone")]);
  return (
    <Select {...props}>
      {[...zones]
        .toSorted((a, b) => a.localeCompare(b))
        .map((zone) => (
          <option key={zone}>{zone}</option>
        ))}
    </Select>
  );
}
