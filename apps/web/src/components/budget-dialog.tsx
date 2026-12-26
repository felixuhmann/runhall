import { budget as budgetContract, endpoints } from "@company/shared";
import type { Budget } from "@company/shared";
import { Check } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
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

interface BudgetProps {
  /** What the model that Ask uses can be measured in. */
  unit: Budget["unit"];
  budget: Budget | null;
}

export function BudgetDialog({
  isOpen,
  onOpenChange,
  ...props
}: BudgetProps & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Set budget</DialogTitle>
          <DialogDescription>
            When it is used up, questions pause and nobody can ask until the next month.
          </DialogDescription>
        </DialogHeader>
        <BudgetForm
          {...props}
          onSaved={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function BudgetForm({ unit, budget, onSaved }: BudgetProps & { onSaved: () => void }) {
  const { workspace } = useShell();
  const save = useChange(workspace.id, (next: Budget | null) =>
    call(endpoints.setBudget, { workspaceId: workspace.id }, { budget: next }),
  );
  const form = useForm<{ amount: number | null }>({
    defaultValues: { amount: budget?.unit === unit ? budget.amount : null },
  });
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit(({ amount }) => {
          save.mutate(amount === null ? null : { unit, amount }, {
            onSuccess: () => {
              toast.success(
                amount === null ? "Ask has no monthly budget." : "The budget is saved.",
              );
              onSaved();
            },
          });
        })(event)
      }
    >
      <FormField
        label={`Monthly budget in ${unit === "usd" ? "US dollars" : "tokens"}`}
        hint="Leave it empty for no limit."
        error={form.formState.errors.amount?.message}
      >
        {(control) => (
          <Input
            {...control}
            {...form.register("amount", {
              // Empty means no limit. The form also passes the value it began with.
              setValueAs: (value: string | number | null) =>
                value === null || value === "" ? null : Number(value),
              validate: (amount) =>
                amount === null ||
                (budgetContract.safeParse({ unit, amount }).error?.issues[0]?.message ?? true),
            })}
            inputMode="decimal"
            autoComplete="off"
          />
        )}
      </FormField>
      {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton icon={Check} type="submit" pending={save.isPending}>
          Save budget
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
