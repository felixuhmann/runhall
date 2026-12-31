import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { EditTextButton } from "@/components/common/icon-button";
import { Fact } from "@/components/common/property-row";
import { TextDialog } from "@/components/common/text-dialog";
import { OutsideLink } from "@/components/common/text-link";

export function TextProperty<Value>({
  label,
  value,
  shown,
  ...dialog
}: {
  label: string;
  value: string | null;
  /** How the value looks, such as a link. */
  shown: ReactNode;
} & Pick<ComponentProps<typeof TextDialog<Value>>, "description" | "read" | "save" | "edit">) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Fact label={label}>
      <span className="flex min-h-7 min-w-0 flex-1 items-center gap-1 pl-2.5">
        {value === null ? null : shown}
        <EditTextButton
          name={label.toLowerCase()}
          isEmpty={value === null}
          onClick={() => {
            setIsOpen(true);
          }}
        />
      </span>
      {isOpen ? (
        <TextDialog
          {...dialog}
          title={label}
          label={label}
          start={value ?? ""}
          onClose={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </Fact>
  );
}

/** An address in the web, by mail or by phone. */
export const Outside = ({ href, children }: { href: string; children: string }) => (
  <OutsideLink href={href} title={children} className="line-clamp-2 min-w-0 wrap-anywhere">
    {children}
  </OutsideLink>
);
