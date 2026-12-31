import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Words } from "@/components/common/choose";
import { Hint } from "@/components/common/hint";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

/** One of a few choices that all stay in sight. */
export const Segmented = <Value extends string>({
  label,
  options,
  value,
  onChange,
  size = "sm",
  isApart = false,
}: {
  label: string;
  options: ReadonlyArray<{ value: Value; name: ReactNode }>;
  value: Value;
  onChange: (value: Value) => void;
  size?: "default" | "sm";
  /** Whether there is room between them. */
  isApart?: boolean;
}) => (
  <ToggleGroup
    variant="outline"
    size={size}
    spacing={isApart ? 2 : 0}
    aria-label={label}
    value={[value]}
    onValueChange={([next]) => {
      const picked = options.find((option) => option.value === next);
      // Pressing the one that is on would leave none.
      if (picked) {
        onChange(picked.value);
      }
    }}
  >
    {options.map(({ value: each, name }) => (
      <ToggleGroupItem key={each} value={each}>
        {name}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
);

/** How a list is laid out, at the end of its toolbar. V changes between the two. */
export const LayoutToggle = <Layout extends string>({
  hint,
  options,
  value,
  onChange,
}: {
  /** Such as “List or board”. */
  hint: string;
  options: ReadonlyArray<{ value: Layout; name: string; icon: LucideIcon }>;
  value: Layout;
  onChange: (layout: Layout) => void;
}) => (
  <ToggleGroup
    className="ml-auto"
    variant="outline"
    size="sm"
    spacing={0}
    aria-label="Layout"
    value={[value]}
    onValueChange={([next]) => {
      const picked = options.find((option) => option.value === next);
      if (picked) {
        onChange(picked.value);
      }
    }}
  >
    {options.map(({ value: each, name, icon: Icon }) => (
      <Hint key={each} label={hint} shortcut="V">
        <ToggleGroupItem value={each} aria-keyshortcuts="v">
          <Icon aria-hidden data-icon="inline-start" />
          <Words>{name}</Words>
        </ToggleGroupItem>
      </Hint>
    ))}
  </ToggleGroup>
);
