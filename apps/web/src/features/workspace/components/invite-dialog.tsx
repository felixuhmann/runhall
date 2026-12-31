import { endpoints, inviteInput, memberRole } from "@company/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { Send } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import { PendingButton } from "@/components/common/buttons";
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
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { explainInvite, roleAccess, roleName } from "@/features/workspace/model/wording";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { useChange } from "@/lib/api/use-change";
import { formatInstant } from "@/lib/format/time";

export function InviteDialog({
  isOpen,
  onOpenChange,
  seatsLeft,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  seatsLeft: number;
}) {
  const { workspace } = useShell();
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="truncate">Invite to {workspace.name}</DialogTitle>
          <DialogDescription>
            They get an email with a link to join.{" "}
            {seatsLeft === 1 ? "1 seat" : `${seatsLeft} seats`} left.
          </DialogDescription>
        </DialogHeader>
        <InviteForm
          onSent={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

const roles = memberRole.options.map((value) => ({ value, label: roleName[value] }));

function InviteForm({ onSent }: { onSent: () => void }) {
  const { workspace } = useShell();
  const invite = useChange(workspace.id, (input: z.infer<typeof inviteInput>) =>
    call(endpoints.invite, { workspaceId: workspace.id }, input),
  );
  const form = useForm<z.infer<typeof inviteInput>>({
    resolver: zodResolver(inviteInput),
    defaultValues: { email: "", role: "member" },
  });
  const role = useWatch({ control: form.control, name: "role" });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit((input) => {
          invite.mutate(input, {
            onSuccess: ({ email, expiresAt }) => {
              toast.success(`Invitation sent to ${email}.`, {
                description: `It expires ${formatInstant(expiresAt)}.`,
              });
              onSent();
            },
          });
        })(event)
      }
    >
      <FieldGroup>
        <FormField label="Email" error={errors.email?.message}>
          {(control) => (
            <Input {...control} {...form.register("email")} type="email" autoComplete="off" />
          )}
        </FormField>
        <FormField label="Role" hint={roleAccess[role]} error={errors.role?.message}>
          {(control) => (
            <Controller
              control={form.control}
              name="role"
              render={({ field: { value, onChange } }) => (
                <Select items={roles} value={value} onValueChange={onChange}>
                  <SelectTrigger {...control} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    {roles.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          )}
        </FormField>
      </FieldGroup>
      {invite.error ? <ErrorText>{explainInvite(invite.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton icon={Send} type="submit" pending={invite.isPending}>
          Send invitation
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
