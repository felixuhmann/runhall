import type { DealSummary } from "@company/shared";
import { ArrowRight, Circle, CircleCheck, Trophy } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { DayField } from "@/components/common/day-field";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { LeaveGuard } from "@/components/common/leave-guard";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWinDeal } from "@/features/deals/hooks/use-win-deal";
import { useShell } from "@/hooks/use-shell";
import { CheckField, FollowUpChoices } from "./closing-fields.tsx";
import { WonProject } from "./won-project.tsx";

interface Props {
  deal: DealSummary;
  onClose: () => void;
}

export const WonDialog = ({ deal, onClose }: Props) => (
  <FormDialog onClose={onClose} className="sm:max-w-2xl">
    <DialogHeader>
      <DialogTitle className="mr-6 wrap-anywhere">{deal.name} is won</DialogTitle>
      <DialogDescription>{deal.company.name}</DialogDescription>
    </DialogHeader>
    <WonFields deal={deal} onClose={onClose} />
  </FormDialog>
);

const done = { value: "done", label: "Done", icon: <CircleCheck aria-hidden /> } as const;
const move = {
  value: "move",
  label: "Move to the project",
  icon: <ArrowRight aria-hidden />,
} as const;
const leave = { value: "leave", label: "Leave", icon: <Circle aria-hidden /> } as const;

function WonFields({ deal, onClose }: Props) {
  const { currency } = useShell().workspace;
  const win = useWinDeal(deal, onClose);
  const { form, write, wrong, today, isPending } = win;
  const amount = (field: "once" | "monthly", label: string) => (
    <TextField
      label={`${label} in ${currency}`}
      error={wrong[field]}
      inputMode="decimal"
      value={form[field]}
      onText={(typed) => {
        write({ [field]: typed });
      }}
    />
  );
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isPending) {
          void win.submit();
        }
      }}
    >
      <LeaveGuard draft={win.draft} />
      <fieldset disabled={isPending} className="grid min-w-0 grid-cols-1 gap-6">
        <div className="grid grid-cols-2 items-start gap-4">
          {amount("once", "Once")}
          {amount("monthly", "Monthly")}
        </div>
        <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-3">
          <DayField
            label="Won on"
            className="max-sm:col-span-2"
            value={form.on}
            max={today}
            error={wrong.on}
            onChange={(on) => {
              write({ on });
            }}
          />
          <DayField
            label="Starts"
            value={form.startsOn}
            onChange={(startsOn) => {
              write({ startsOn });
            }}
          />
          <DayField
            label="Ends"
            value={form.endsOn}
            error={wrong.endsOn}
            onChange={(endsOn) => {
              write({ endsOn });
            }}
          />
        </div>
        <WonProject deal={deal} win={win} />
        <FollowUpChoices
          followUps={win.followUps}
          options={form.kind === "none" ? [done, leave] : [done, move, leave]}
          thenOf={win.thenOf}
          onChange={win.setThen}
        />
        {win.isNew ? (
          <CheckField isChecked={win.makeCustomer} onChange={win.setMakeCustomer}>
            Make {deal.company.name} a customer
          </CheckField>
        ) : null}
        {win.problem ? <ErrorText>{win.problem}</ErrorText> : null}
      </fieldset>
      <DialogFooter>
        <CancelButton isSaving={isPending} />
        <PendingButton icon={Trophy} type="submit" pending={isPending}>
          Mark as won
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
