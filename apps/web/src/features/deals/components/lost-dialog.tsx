import { closeDealInput, lostReason, lostReasonName } from "@company/shared";
import type { DealSummary, LostReason } from "@company/shared";
import { Ban, Circle, CircleSlash } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { DayField } from "@/components/common/day-field";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useCloseDeal } from "@/features/deals/hooks/use-closing";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useToday } from "@/hooks/use-shell";
import { FollowUpChoices } from "./closing-fields.tsx";

interface Props {
  deal: DealSummary;
  onClose: () => void;
}

export const LostDialog = ({ deal, onClose }: Props) => (
  <FormDialog onClose={onClose} className="sm:max-w-xl">
    <DialogHeader>
      <DialogTitle className="mr-6 wrap-anywhere">{deal.name} is lost</DialogTitle>
      <DialogDescription>{deal.company.name}</DialogDescription>
    </DialogHeader>
    <LostForm deal={deal} onClose={onClose} />
  </FormDialog>
);

const reasons = lostReason.options.map((value) => ({ value, label: lostReasonName[value] }));
const options = [
  { value: "cancel" as const, label: "Canceled", icon: <CircleSlash aria-hidden /> },
  { value: "leave" as const, label: "Leave", icon: <Circle aria-hidden /> },
];

function LostForm({ deal, onClose }: Props) {
  const today = useToday();
  const open = useFollowUps().followUps.get(deal.id) ?? [];
  // The same for every try, so that sending again after a lost answer loses it once.
  const [id] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState<LostReason | null>(null);
  const [note, setNote] = useState("");
  const [on, setOn] = useState(today);
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [wrong, setWrong] = useState<{ on?: string; reason?: string; note?: string }>({});
  const { close, isPending, problem } = useCloseDeal(deal);
  const draft = useFormDraft(reason !== null || note !== "", note, isPending);
  const submit = async () => {
    if (reason === null) {
      setWrong({ reason: "Choose the reason." });
      return;
    }
    if (!on || on > today) {
      setWrong({ on: on ? "This day is still to come." : "Enter the day of the answer." });
      return;
    }
    const { data, error } = closeDealInput.safeParse({
      to: "lost",
      id,
      on,
      reason,
      note: note.trim() || null,
      followUps: open.flatMap(({ number }) => (left.has(number) ? [] : { number, then: "cancel" })),
    });
    if (error) {
      setWrong({ note: error.issues[0]?.message ?? "" });
      return;
    }
    setWrong({});
    if (await close(data)) {
      draft.set(false);
      onClose();
      toast.success(`${deal.name} is marked as lost.`);
    }
  };
  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isPending) {
          void submit();
        }
      }}
    >
      <LeaveGuard draft={draft} />
      <fieldset disabled={isPending} className="grid min-w-0 grid-cols-1 gap-6">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <FormField label="Reason" error={wrong.reason}>
            {(control) => (
              <Select
                items={reasons}
                value={reason}
                onValueChange={(value) => {
                  setReason(value);
                }}
              >
                <SelectTrigger {...control} className="w-full">
                  <SelectValue placeholder="Choose a reason" />
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false}>
                  {reasons.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <DayField label="Lost on" value={on} max={today} error={wrong.on} onChange={setOn} />
        </div>
        <FormField
          label="Note"
          hint="Optional. What the customer said, in one line."
          error={wrong.note}
        >
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              value={note}
              onChange={({ target }) => {
                setNote(target.value);
              }}
            />
          )}
        </FormField>
        <FollowUpChoices
          followUps={open}
          options={options}
          thenOf={(number) => (left.has(number) ? "leave" : "cancel")}
          onChange={(number, then) => {
            const next = new Set(left);
            if (then === "leave") {
              next.add(number);
            } else {
              next.delete(number);
            }
            setLeft(next);
          }}
        />
        {problem ? <ErrorText>{problem}</ErrorText> : null}
      </fieldset>
      <DialogFooter>
        <CancelButton isSaving={isPending} />
        <PendingButton icon={Ban} type="submit" pending={isPending}>
          Mark as lost
        </PendingButton>
      </DialogFooter>
    </form>
  );
}
