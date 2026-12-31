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

/** The name at the head of a screen, with a dialog to change it. */
export function EditableName({
  name,
  edit,
  dialog,
}: {
  name: string;
  edit: EditState;
  dialog: Dialog<string>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <div className="flex items-start gap-2">
        <p className="min-w-0 text-3xl font-semibold tracking-tight wrap-anywhere">{name}</p>
        <Button
          variant="ghost"
          size="icon-sm"
          className="mt-1"
          aria-label="Edit name"
          title="Edit name"
          onClick={() => {
            setIsOpen(true);
          }}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
      {isOpen ? (
        <TextDialog
          {...dialog}
          label="Name"
          start={name}
          edit={edit}
          onClose={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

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
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="grid gap-1">
      <EditableName name={name} edit={edit} dialog={nameDialog} />
      <div className="flex items-start gap-2">
        {line === null ? null : (
          <p className="min-w-0 pt-0.5 wrap-anywhere text-muted-foreground">{line}</p>
        )}
        <EditTextButton
          name={lineName}
          isEmpty={line === null}
          onClick={() => {
            setIsOpen(true);
          }}
        />
      </div>
      {children}
      {isOpen ? (
        <TextDialog
          {...lineDialog}
          label={lineName.charAt(0).toUpperCase() + lineName.slice(1)}
          start={line ?? ""}
          edit={edit}
          onClose={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
