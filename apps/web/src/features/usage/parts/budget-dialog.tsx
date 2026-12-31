import { budget as budgetContract, budgetUnitOf, endpoints } from "@company/shared";
import type { Budget, Member, ModelConnection, PersonBudget } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Check, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { personBudgetQuery } from "@/features/usage/api/queries";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";
import { formatNames } from "@/lib/format/names";
import { formatAmount } from "@/lib/format/numbers";

interface Opened {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

type Named = Pick<Member, "userId" | "name">;

const units = [
  { value: "usd", label: "US dollars" },
  { value: "tokens", label: "Tokens" },
] as const;

/** What all work with the models of a provider may use in a month. */
export function ProviderBudgetDialog({
  connection: { id: connectionId, name, models, budget },
  ...opened
}: Opened & { connection: ModelConnection }) {
  const { workspace } = useShell();
  return (
    <BudgetDialog
      {...opened}
      name={name}
      description="When it is used up, work with these models pauses until the next month. Work with other providers goes on."
    >
      <BudgetForm
        name={name}
        period="Monthly"
        unit={budgetUnitOf(models)}
        budget={budget}
        save={(next) =>
          call(endpoints.setBudget, { workspaceId: workspace.id, connectionId }, { budget: next })
        }
        onSaved={() => {
          opened.onOpenChange(false);
        }}
      />
    </BudgetDialog>
  );
}

/** What everything that counts for a person may use in a week. */
export function PersonBudgetDialog({ member, ...opened }: Opened & { member: Named }) {
  return (
    <BudgetDialog
      {...opened}
      name={member.name}
      description="It covers all their work, with every agent and provider, and help with writing. When it is used up, that pauses until Monday, 00:00 UTC."
    >
      <PersonBudgetLoader
        member={member}
        onSaved={() => {
          opened.onOpenChange(false);
        }}
      />
    </BudgetDialog>
  );
}

function PersonBudgetLoader({ member, onSaved }: { member: Named; onSaved: () => void }) {
  const { workspace } = useShell();
  const query = useQuery(personBudgetQuery(workspace.id, member.userId));
  return (
    <Loaded query={query}>
      {(stored) => <PersonBudgetForm member={member} stored={stored} onSaved={onSaved} />}
    </Loaded>
  );
}

function PersonBudgetForm({
  member: { userId, name },
  stored: { budget, used, unpriced },
  onSaved,
}: {
  member: Named;
  stored: PersonBudget;
  onSaved: () => void;
}) {
  const { workspace } = useShell();
  const [unit, setUnit] = useState(budget?.unit ?? (unpriced.length > 0 ? "tokens" : "usd"));
  return (
    <>
      <FormField label="Count in">
        {(control) => (
          <Select
            items={units}
            value={unit}
            onValueChange={(value) => {
              setUnit(value ?? unit);
            }}
          >
            <SelectTrigger {...control} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {units.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
      {unit === "usd" && unpriced.length > 0 ? (
        <Alert role="note">
          <TriangleAlert />
          <AlertDescription className="wrap-anywhere">
            Dollars leave out{" "}
            {formatNames(unpriced.map(({ provider, model }) => `${model} of ${provider}`))}, because
            nobody reports what {unpriced.length === 1 ? "it costs" : "they cost"}. Tokens count
            every model.
          </AlertDescription>
        </Alert>
      ) : null}
      <BudgetForm
        key={unit}
        name={name}
        period="Weekly"
        unit={unit}
        budget={budget}
        note={
          unit === "usd"
            ? `Reported costs this week: ${formatAmount(unit, used.usd)}. `
            : `Used ${formatAmount(unit, used.tokens)} this week. `
        }
        save={(next) =>
          call(endpoints.setPersonBudget, { workspaceId: workspace.id, userId }, { budget: next })
        }
        onSaved={onSaved}
      />
    </>
  );
}

function BudgetDialog({
  isOpen,
  onOpenChange,
  name,
  description,
  children,
}: Opened & { name: string; description: string; children: ReactNode }) {
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-svh overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">Set budget of {name}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function BudgetForm({
  name,
  period,
  unit,
  budget,
  note = "",
  save,
  onSaved,
}: {
  name: string;
  period: "Monthly" | "Weekly";
  unit: Budget["unit"];
  /** The one that is set now, which can be in the other unit. */
  budget: Budget | null;
  note?: string;
  save: (budget: Budget | null) => Promise<ModelConnection | PersonBudget>;
  onSaved: () => void;
}) {
  const { workspace } = useShell();
  const change = useChange(workspace.id, save);
  const form = useForm<{ amount: number | null }>({
    defaultValues: { amount: budget?.unit === unit ? budget.amount : null },
  });
  const replaced =
    budget && budget.unit !== unit
      ? `This replaces the budget of ${formatAmount(budget.unit, budget.amount)}. `
      : "";
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) =>
        void form.handleSubmit(({ amount }) => {
          change.mutate(amount === null ? null : { unit, amount }, {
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
        label={`${period} budget in ${unit === "usd" ? "US dollars" : "tokens"}`}
        hint={`${note}${replaced}Leave it empty for no limit.`}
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
      {change.error ? <ErrorText>{explain(change.error)}</ErrorText> : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton icon={Check} type="submit" pending={change.isPending}>
          Save budget
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
