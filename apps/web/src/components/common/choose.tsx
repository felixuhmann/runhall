import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** What stands on a button on a wide screen only. Its icon has a name for a screen reader. */
export const Words = ({ children }: { children: ReactNode }) => (
  <span className="max-sm:sr-only">{children}</span>
);

export function Choose<Value extends string>({
  label,
  icon: Icon,
  options,
  names,
  value,
  onChange,
}: {
  label: string;
  icon: LucideIcon;
  options: ReadonlyArray<Value>;
  names: Record<Value, string>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        <Icon aria-hidden data-icon="inline-start" />
        <Words>
          {label}: {names[value]}
        </Words>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} closeOnClick>
              {names[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
