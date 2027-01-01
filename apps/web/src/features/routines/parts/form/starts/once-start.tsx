import { Input } from "@/components/ui/input";
import type { StartProps } from "./start-props.ts";
import { TimeInput } from "./time-input.tsx";
import { ZoneButton } from "./zone-button.tsx";

/** One day and one time. */
export function OnceStart({ start, kind, onChange }: StartProps<"once">) {
  const [day = "", time = ""] = start.at.split("T");
  return (
    <>
      {kind}
      <div className="flex gap-2">
        <Input
          type="date"
          aria-label="Day"
          className="flex-1"
          value={day}
          max="9999-12-31"
          onChange={({ target }) => {
            onChange({ ...start, at: `${target.value}T${time}` });
          }}
        />
        <TimeInput
          label="Time"
          value={time}
          onChange={(next) => {
            onChange({ ...start, at: `${day}T${next}` });
          }}
        />
      </div>
      <div className="flex flex-wrap">
        <ZoneButton
          value={start.timeZone}
          onChange={(timeZone) => {
            onChange({ ...start, timeZone });
          }}
        />
      </div>
    </>
  );
}
