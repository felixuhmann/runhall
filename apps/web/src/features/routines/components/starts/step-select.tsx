import { everyInWords } from "@company/shared";
import { OptionSelect } from "@/components/common/option-select";
import { STEPS } from "@/features/routines/model/starts";

/** Every so many minutes. An agent can choose another step than these. */
export const StepSelect = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (minutes: number) => void;
}) => (
  <OptionSelect
    aria-label="How often"
    className="min-w-36 flex-1"
    value={String(value)}
    options={[...new Set([...STEPS, value])]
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
