import { budget as budgetContract, budgetUnitOf, endpoints } from "@company/shared";
import type { Budget, ModelConnection } from "@company/shared";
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
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { explain, formatAmount } from "@/lib/messages";
import { useChange } from "@/lib/queries";

interface BudgetProps {
  connection: ModelConnection;
}

export function BudgetDialog({
  isOpen,
  onOpenChange,
  connection,
}: BudgetProps & { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">Set budget of {connection.name}</DialogTitle>
          <DialogDescription>
            When it is used up, work with these models pauses until the next month. Work with other
            providers goes on.
          </DialogDescription>
        </DialogHeader>
        <BudgetForm
          connection={connection}
          onSaved={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function BudgetForm({
  connection: { id: connectionId, name, models, budget },
  onSaved,
}: BudgetProps & { onSaved: () => void }) {
  const { workspace } = useShell();
  const unit = budgetUnitOf(models);
  const save = useChange(workspace.id, (next: Budget | null) =>
    call(endpoints.setBudget, { workspaceId: workspace.id, connectionId }, { budget: next }),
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
                amount === null ? `${name} has no budget now.` : `The budget of ${name} is saved.`,
              );
              onSaved();
            },
          });
        })(event)
      }
    >
      <FormField
        label={`Monthly budget in ${unit === "usd" ? "US dollars" : "tokens"}`}
        hint={
          budget && budget.unit !== unit
            ? `This replaces the budget of ${formatAmount(budget.unit, budget.amount)}. Leave it empty for no limit.`
            : "Leave it empty for no limit."
        }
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
