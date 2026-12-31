import { Input } from "@/components/ui/input";
import { FormField } from "./form-field.tsx";

export function DayField({
  label,
  value,
  onChange,
  max = "9999-12-31",
  error,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (day: string) => void;
  max?: string;
  error?: string | undefined;
  className?: string;
}) {
  return (
    <div className={className}>
      <FormField label={label} error={error}>
        {(control) => (
          <Input
            {...control}
            type="date"
            value={value}
            min="0001-01-01"
            max={max}
            onChange={({ target }) => {
              onChange(target.value);
            }}
          />
        )}
      </FormField>
    </div>
  );
}
