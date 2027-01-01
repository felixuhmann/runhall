import type { DealSummary } from "@company/shared";
import { Users } from "lucide-react";
import { OptionSelect } from "@/components/common/option-select";
import { useOwnerField } from "@/features/customers/parts/filter-fields";

const EVERYONE = "everyone";
/** Whose deals count. `owner` is as in the filter of deals, and null for everyone. */
export function OwnerSelect({
  deals,
  owner,
  onChange,
}: {
  deals: Array<DealSummary>;
  owner: string | null;
  onChange: (owner: string | null) => void;
}) {
  const { choices, gone } = useOwnerField(deals);
  const owners = [
    { value: EVERYONE, label: "Everyone" },
    ...choices.map(({ value, name }) => ({ value, label: name })),
    ...(owner === null || choices.some(({ value }) => value === owner)
      ? []
      : [{ value: owner, label: gone }]),
  ];
  return (
    <OptionSelect
      isLong
      aria-label="Owner"
      className="max-w-full"
      icon={<Users aria-hidden />}
      options={owners}
      value={owner ?? EVERYONE}
      onChange={(value) => {
        onChange(value === EVERYONE ? null : value);
      }}
    />
  );
}
