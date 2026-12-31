import { Pencil } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { EditTextButton } from "@/components/common/buttons";
import { TextDialog } from "@/components/common/text-dialog";
import { Button } from "@/components/ui/button";
import type { EditState } from "@/hooks/use-edit";

type Dialog<Value> = Pick<
  ComponentProps<typeof TextDialog<Value>>,
  "title" | "description" | "read" | "save"
>;

/** A name with one line below it, each with a dialog to change it. */
export function Title<Line>({
  name,
  line,
  lineName,
  edit,
  nameDialog,
  lineDialog,
  children,
}: {
  name: string;
  line: string | null;
  /** What the line is, such as summary. */
  lineName: string;
  edit: EditState;
  nameDialog: Dialog<string>;
  lineDialog: Dialog<Line>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState<"name" | "line" | null>(null);
  const close = () => {
    setOpen(null);
  };
  return (
    <div className="grid gap-1">
      <div className="flex items-start gap-2">
        <p className="min-w-0 text-3xl font-semibold tracking-tight wrap-anywhere">{name}</p>
        <Button
          variant="ghost"
          size="icon-sm"
          className="mt-1"
          aria-label="Edit name"
          title="Edit name"
          onClick={() => {
            setOpen("name");
          }}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
      <div className="flex items-start gap-2">
        {line === null ? null : (
          <p className="min-w-0 pt-0.5 wrap-anywhere text-muted-foreground">{line}</p>
        )}
        <EditTextButton
          name={lineName}
          isEmpty={line === null}
          onClick={() => {
            setOpen("line");
          }}
        />
      </div>
      {children}
      {open === "name" ? (
        <TextDialog {...nameDialog} label="Name" start={name} edit={edit} onClose={close} />
      ) : null}
      {open === "line" ? (
        <TextDialog
          {...lineDialog}
          label={lineName.charAt(0).toUpperCase() + lineName.slice(1)}
          start={line ?? ""}
          edit={edit}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
