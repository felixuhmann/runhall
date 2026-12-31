import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field";

/** Something in the form that nobody can change here. */
export const FixedField = ({
  label,
  icon: Icon,
  hint,
  children,
}: {
  label: string;
  icon: LucideIcon | null;
  hint?: string;
  children: ReactNode;
}) => (
  <Field>
    <FieldTitle>{label}</FieldTitle>
    <div className="flex min-w-0 items-start gap-2 text-sm">
      {Icon ? <Icon aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </div>
    {hint ? <FieldDescription>{hint}</FieldDescription> : null}
  </Field>
);
