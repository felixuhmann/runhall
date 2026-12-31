import { Input } from "@/components/ui/input";

/** What clocks show. */
export const TimeInput = ({
  label,
  value,
  focusRef,
  onChange,
}: {
  label: string;
  value: string;
  focusRef?: ((control: HTMLElement | null) => void) | undefined;
  onChange: (time: string) => void;
}) => (
  <Input
    ref={focusRef}
    type="time"
    aria-label={label}
    className="w-28 shrink-0"
    value={value}
    onChange={({ target }) => {
      onChange(target.value);
    }}
  />
);
