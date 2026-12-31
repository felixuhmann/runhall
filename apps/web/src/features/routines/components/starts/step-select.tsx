import { everyInWords } from "@company/shared";
import { OptionSelect } from "@/components/common/option-select";

/** Every so many minutes. An agent can choose another step than these. */
export const StepSelect = ({
  value,
  steps,
  onChange,
}: {
  value: number;
  steps: ReadonlyArray<number>;
  onChange: (minutes: number) => void;
}) => (
  <OptionSelect
    aria-label="How often"
    className="min-w-36 flex-1"
    value={String(value)}
    options={[...new Set([...steps, value])]
      .toSorted((one, other) => one - other)
      .map((minutes) => {
        const words = everyInWords(minutes);
        return { value: String(minutes), label: words.slice(0, 1).toUpperCase() + words.slice(1) };
      })}
    onChange={(minutes) => {
      onChange(Number(minutes));
    }}
  />
);
