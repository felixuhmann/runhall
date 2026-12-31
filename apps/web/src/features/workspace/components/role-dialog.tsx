import { endpoints, saveReadRoleInput } from "@company/shared";
import type { Member, ReadRole, SaveReadRoleInput } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { PendingButton } from "@/components/common/buttons";
import { Checklist, toggled } from "@/components/common/checklist";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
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
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PeopleGroup } from "@/features/people/parts/people-group";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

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
            Its people can read and edit every page that is open to the role. A public agent can
            read with it too.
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
    defaultValues: {
      name: role?.name ?? "",
      unrestricted: role?.unrestricted ?? false,
      memberIds: role?.memberIds ?? [],
    },
  });
  return (
    <form
      noValidate
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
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
      <Controller
        control={form.control}
        name="unrestricted"
        render={({ field: { value, onChange } }) => (
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="reads-every-page">Reads every page</FieldLabel>
              <FieldDescription>
                {value
                  ? "Its people read every page of the workspace, like the owner, also pages that are open to nobody. So does every agent that reads with this role, for everyone who can use it."
                  : "Its people read the pages that are open to this role or to them."}
              </FieldDescription>
            </FieldContent>
            <Switch id="reads-every-page" checked={value} onCheckedChange={onChange} />
          </Field>
        )}
      />
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton icon={Check} type="submit" pending={save.isPending}>
          {role ? "Save" : "Create role"}
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
