import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LEFT_OUT } from "@/features/sales-import/model/sales-import";
import type { Goal } from "@/features/sales-import/model/sales-import";

export function GoalSelect({
  label,
  value,
  none,
  groups,
  onChange,
}: {
  label: string;
  value: string | null;
  none: string;
  groups: Array<{ name: string; goals: Array<Goal> }>;
  onChange: (to: string | null) => void;
}) {
  const filled = groups.filter(({ goals }) => goals.length > 0);
  const leave = { value: LEFT_OUT, label: none };
  return (
    <Select
      items={[leave, ...filled.flatMap(({ goals }) => goals)]}
      value={value ?? LEFT_OUT}
      onValueChange={(next) => {
        onChange(next === LEFT_OUT ? null : next);
      }}
    >
      <SelectTrigger aria-label={label} className="w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="max-h-80">
        <SelectGroup>
          <SelectItem value={LEFT_OUT}>{none}</SelectItem>
        </SelectGroup>
        {filled.map(({ name, goals }) => (
          <SelectGroup key={name}>
            <SelectLabel>{name}</SelectLabel>
            {goals.map((goal) => (
              <SelectItem key={goal.value} value={goal.value}>
                {goal.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
