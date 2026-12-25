import { zodResolver } from "@hookform/resolvers/zod";
import { endpoints, saveReadRoleInput } from "@company/shared";
import type { Member, ReadRole, SaveReadRoleInput } from "@company/shared";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { PendingButton } from "@/components/buttons";
import { Checklist, PeopleGroup, toggled } from "@/components/checklist";
import { ErrorText } from "@/components/feedback";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { call } from "@/lib/api";
import { explain } from "@/lib/messages";
import { useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

interface Props {
  /** Absent for a new one. */
  role?: ReadRole | undefined;
  members: Array<Member>;
  onSaved: (role: ReadRole) => void;
}

/** Names a role and fills it with people. */
export function RoleDialog({
  isOpen,
  onOpenChange,
  ...props
}: Props & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{props.role ? "Edit role" : "New role"}</DialogTitle>
          <DialogDescription>
            Its people can read and edit every page that is open to the role.
          </DialogDescription>
        </DialogHeader>
        <RoleForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function RoleForm({ role, members, onSaved }: Props) {
  const { workspace } = useShell();
  // Sending a new role again after a lost answer must not add a second one.
  const [roleId] = useState(() => role?.id ?? crypto.randomUUID());
  const save = useChange(workspace.id, (input: SaveReadRoleInput) =>
    call(endpoints.saveReadRole, { workspaceId: workspace.id, roleId }, input),
  );
  const form = useForm<SaveReadRoleInput>({
    resolver: zodResolver(saveReadRoleInput),
    defaultValues: { name: role?.name ?? "", memberIds: role?.memberIds ?? [] },
  });
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        // The dialog can stand in front of another form.
        event.stopPropagation();
        void form.handleSubmit((input) => {
          save.mutate(input, { onSuccess: onSaved });
        })(event);
      }}
    >
      <FormField label="Name" error={form.formState.errors.name?.message}>
        {(control) => (
          <Input {...control} {...form.register("name")} autoComplete="off" placeholder="Finance" />
        )}
      </FormField>
      <Controller
        control={form.control}
        name="memberIds"
        render={({ field: { value, onChange } }) => (
          <Checklist label="People in this role" placeholder="Find people…">
            <PeopleGroup
              members={members}
              chosen={value}
              onToggle={(userId) => {
                onChange(toggled(value, userId));
              }}
            />
          </Checklist>
        )}
      />
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton type="submit" pending={save.isPending}>
          {role ? "Save" : "Create role"}
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
