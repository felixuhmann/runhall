import type { FieldType } from "@company/shared";
import { Calendar, Hash, List, Type } from "lucide-react";
import type { LucideIcon } from "lucide-react";

const fieldTypes: Record<FieldType, LucideIcon> = {
  text: Type,
  number: Hash,
  date: Calendar,
  choice: List,
};
export function FieldIcon({ type }: { type: FieldType }) {
  const Icon = fieldTypes[type];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}
