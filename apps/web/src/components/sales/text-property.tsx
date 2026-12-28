import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Fact } from "@/components/property-row";
import { TextDialog } from "@/components/text-dialog";
import { Button } from "@/components/ui/button";

/** One line among the properties, with a dialog to change it. */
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
  const name = label.toLowerCase();
  return (
    <Fact label={label}>
      <span className="flex min-h-7 min-w-0 flex-1 items-center gap-1 pl-2.5">
        {value === null ? null : shown}
        <Button
          variant="ghost"
          size={value === null ? "sm" : "icon-sm"}
          className={value === null ? "-ml-2.5" : ""}
          aria-label={value === null ? undefined : `Edit ${name}`}
          title={value === null ? undefined : `Edit ${name}`}
          onClick={() => {
            setIsOpen(true);
          }}
        >
          {value === null ? (
            <>
              <Plus aria-hidden data-icon="inline-start" />
              Add {name}
            </>
          ) : (
            <Pencil aria-hidden />
          )}
        </Button>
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
  <a
    href={href}
    title={children}
    {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : null)}
    className="line-clamp-2 min-w-0 rounded-md wrap-anywhere outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {children}
  </a>
);
