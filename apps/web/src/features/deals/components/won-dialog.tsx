import { closeDealInput, sawOf } from "@company/shared";
import type { Deal, DealSummary, Winning } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Circle, CircleCheck, Trophy } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { DayField } from "@/components/common/day-field";
import { ErrorText } from "@/components/common/feedback";
import { CancelButton, FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { LeaveGuard } from "@/components/common/leave-guard";
import { DayPicker } from "@/components/common/picker";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useCustomer } from "@/features/customers/parts/company-picker";
import { useClosing } from "@/features/deals/hooks/use-closing";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import { NO_AMOUNT, readAmount, writeAmount } from "@/features/deals/model/amount";
import { projectPath } from "@/features/projects/model/address";
import { LeadPicker } from "@/features/projects/parts/pickers";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell, useToday } from "@/hooks/use-shell";
import { Box, CheckField, FollowUpChoices } from "./closing-fields.tsx";
import { DealProjectPicker } from "./deal-project-picker.tsx";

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
    <WonForm deal={deal} onClose={onClose} />
  </FormDialog>
);

const projectKinds = [
  { value: "new", label: "New" },
  { value: "known", label: "Existing" },
  { value: "none", label: "None" },
] as const;
type ProjectOf = (typeof projectKinds)[number]["value"];

type Then = Winning["followUps"][number]["then"] | "leave";
const done = { value: "done", label: "Done", icon: <CircleCheck aria-hidden /> } as const;
const move = {
  value: "move",
  label: "Move to the project",
  icon: <ArrowRight aria-hidden />,
} as const;
const leave = { value: "leave", label: "Leave", icon: <Circle aria-hidden /> } as const;

/** Whether an earlier try, whose answer got lost, already won it as it is asked for now. */
const isAsSent = (made: Deal, sent: Winning) =>
  made.closedOn === sent.on &&
  made.once === sent.once &&
  made.monthly === sent.monthly &&
  made.startsOn === sent.startsOn &&
  made.endsOn === sent.endsOn &&
  (made.project?.id ?? null) === (sent.project.kind === "none" ? null : sent.project.id) &&
  (sent.project.kind !== "new" || made.project?.name === sent.project.name);

/** What the dialog shows of a deal before someone types. */
const textOf = ({ once, monthly, startsOn, endsOn }: Winning["saw"], today: string) => ({
  once: writeAmount(once),
  monthly: writeAmount(monthly),
  startsOn: startsOn ?? today,
  endsOn: endsOn ?? "",
});

type Problems = Partial<Record<"on" | "once" | "monthly" | "endsOn" | "name" | "form", string>>;
const fieldOf = (path: Array<PropertyKey>): keyof Problems => {
  const [first, second] = path;
  return first === "on" || first === "once" || first === "monthly" || first === "endsOn"
    ? first
    : second === "name"
      ? "name"
      : "form";
};

function WonForm({ deal, onClose }: Props) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const today = useToday();
  const { data: people } = useQuery(peopleQuery(workspace.id));
  const open = useFollowUps().followUps.get(deal.id) ?? [];
  const { company } = useCustomer(deal.company.id);
  // The same for every try, so that sending again after a lost answer wins it once.
  const [ids] = useState(() => ({ request: crypto.randomUUID(), project: crypto.randomUUID() }));
  /** What this replaces. It stays when the deal behind the dialog changes, so that nobody misses that. */
  const [saw, setSaw] = useState(() => sawOf(deal));
  const [text, setText] = useState({ ...textOf(saw, today), on: today, name: deal.name });
  const [kind, setKind] = useState<ProjectOf>(saw.projectId === null ? "new" : "known");
  const [knownId, setKnownId] = useState(saw.projectId);
  /** Undefined until someone chooses. Then it is the owner of the deal. */
  const [chosenLead, setLead] = useState<string | null>();
  const [targetOn, setTargetOn] = useState<string | null>(null);
  const [along, setAlong] = useState({ withDescription: true, withLinks: true });
  const [makeCustomer, setMakeCustomer] = useState(true);
  const [then, setThen] = useState<Record<number, Then>>({});
  const [isTouched, setIsTouched] = useState(false);
  const [wrong, setWrong] = useState<Problems>({});
  /** Whatever nobody touched follows the deal, and the rest stays as it was typed. */
  const follow = (now: Deal) => {
    if (now.state !== "open") {
      return;
    }
    const next = sawOf(now);
    const [before, after] = [textOf(saw, today), textOf(next, today)];
    const shown = { ...text };
    for (const field of ["once", "monthly", "startsOn", "endsOn"] as const) {
      if (shown[field] === before[field]) {
        shown[field] = after[field];
      }
    }
    setText(shown);
    const isProjectTouched =
      kind !== (saw.projectId === null ? "new" : "known") ||
      knownId !== saw.projectId ||
      text.name !== deal.name ||
      chosenLead !== undefined ||
      targetOn !== null;
    if (!isProjectTouched) {
      setKind(next.projectId === null ? "new" : "known");
      setKnownId(next.projectId);
    }
    setSaw(next);
  };
  const { close, isPending, problem, setProblem } = useClosing(deal, follow);
  const draft = useFormDraft(isTouched, "", isPending);
  const owner = deal.owner?.userId;
  const leadId =
    chosenLead === undefined
      ? (people?.members.find(({ userId }) => userId === owner)?.userId ?? me.user.id)
      : chosenLead;
  const thenOf = (number: number): Then => {
    const chosen = then[number] ?? "done";
    return chosen === "move" && kind === "none" ? "leave" : chosen;
  };
  const write = (next: Partial<typeof text>) => {
    setIsTouched(true);
    setText({ ...text, ...next });
  };
  const isNew = company?.relationship === "prospect" || company?.relationship === "former_customer";
  const submit = async () => {
    const [once, monthly] = [readAmount(text.once), readAmount(text.monthly)];
    if (once === undefined || monthly === undefined) {
      setWrong({
        ...(once === undefined && { once: NO_AMOUNT }),
        ...(monthly === undefined && { monthly: NO_AMOUNT }),
      });
      return;
    }
    if (!text.on || text.on > today) {
      setWrong({ on: text.on ? "This day is still to come." : "Enter the day of the answer." });
      return;
    }
    if (kind === "known" && knownId === null) {
      setWrong({ form: "Choose the project, or None." });
      return;
    }
    const { withLinks } = along;
    const { data, error } = closeDealInput.safeParse({
      to: "won",
      id: ids.request,
      on: text.on,
      once,
      monthly,
      startsOn: text.startsOn || null,
      endsOn: text.endsOn || null,
      project:
        kind === "new"
          ? { kind, id: ids.project, name: text.name, leadId, targetOn, ...along }
          : kind === "known"
            ? { kind, id: knownId, withLinks }
            : { kind },
      followUps: open.flatMap(({ number }) => {
        const chosen = thenOf(number);
        return chosen === "leave" ? [] : { number, then: chosen };
      }),
      customerFrom: isNew && makeCustomer ? company.relationship : null,
      saw,
    });
    if (error || data.to !== "won") {
      const issue = error?.issues[0];
      setWrong({ [fieldOf(issue?.path ?? [])]: issue?.message });
      return;
    }
    setWrong({});
    const made = await close(data);
    if (!made) {
      return;
    }
    draft.set(false);
    onClose();
    if (!isAsSent(made, data)) {
      toast.info(`An earlier try already won ${made.name}, before you changed this. Look at it.`);
      return;
    }
    const { project } = made;
    toast.success(`${made.name} is won.`, {
      ...(project && {
        action: {
          label: "Open project",
          onClick: () =>
            void navigate(projectPath(workspace.id, { kind: "project", id: project.id })),
        },
      }),
    });
  };
  const amount = (field: "once" | "monthly", label: string) => (
    <FormField label={`${label} in ${workspace.currency}`} error={wrong[field]}>
      {(control) => (
        <Input
          {...control}
          inputMode="decimal"
          autoComplete="off"
          value={text[field]}
          onChange={({ target }) => {
            write({ [field]: target.value });
          }}
        />
      )}
    </FormField>
  );
  const shown = wrong.form ?? problem;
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
        <div className="grid grid-cols-2 items-start gap-4">
          {amount("once", "Once")}
          {amount("monthly", "Monthly")}
        </div>
        <div className="grid grid-cols-2 items-start gap-4 sm:grid-cols-3">
          <DayField
            label="Won on"
            className="max-sm:col-span-2"
            value={text.on}
            max={today}
            error={wrong.on}
            onChange={(on) => {
              write({ on });
            }}
          />
          <DayField
            label="Starts"
            value={text.startsOn}
            onChange={(startsOn) => {
              write({ startsOn });
            }}
          />
          <DayField
            label="Ends"
            value={text.endsOn}
            error={wrong.endsOn}
            onChange={(endsOn) => {
              write({ endsOn });
            }}
          />
        </div>
        <Box
          title="Project"
          aside={
            <ToggleGroup
              variant="outline"
              size="sm"
              spacing={0}
              aria-label="Project"
              value={[kind]}
              onValueChange={([next]) => {
                const chosen = projectKinds.find(({ value }) => value === next);
                if (chosen) {
                  setKind(chosen.value);
                  setProblem(null);
                  setWrong({});
                }
              }}
            >
              {projectKinds.map(({ value, label }) => (
                <ToggleGroupItem key={value} value={value}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          }
        >
          {kind === "new" ? (
            <>
              <FormField label="Name" error={wrong.name}>
                {(control) => (
                  <Input
                    {...control}
                    autoComplete="off"
                    value={text.name}
                    onChange={({ target }) => {
                      write({ name: target.value });
                    }}
                  />
                )}
              </FormField>
              <div className="flex min-w-0 flex-wrap gap-2">
                <LeadPicker kind="project" value={leadId} onChange={setLead} />
                <DayPicker label="Target" value={targetOn} onChange={setTargetOn} />
              </div>
              <CheckField
                isChecked={along.withDescription}
                onChange={(withDescription) => {
                  setAlong({ ...along, withDescription });
                }}
              >
                Start its home page with the description of the deal
              </CheckField>
            </>
          ) : null}
          {kind === "known" ? (
            <div className="flex min-w-0">
              <DealProjectPicker
                companyId={deal.company.id}
                value={knownId}
                known={deal.project}
                onChange={setKnownId}
              />
            </div>
          ) : null}
          {kind === "none" ? null : (
            <CheckField
              isChecked={along.withLinks}
              onChange={(withLinks) => {
                setAlong({ ...along, withLinks });
              }}
            >
              Take over pages and links
            </CheckField>
          )}
        </Box>
        <FollowUpChoices
          followUps={open}
          options={kind === "none" ? [done, leave] : [done, move, leave]}
          thenOf={thenOf}
          onChange={(number, chosen) => {
            setThen({ ...then, [number]: chosen });
          }}
        />
        {isNew ? (
          <CheckField isChecked={makeCustomer} onChange={setMakeCustomer}>
            Make {deal.company.name} a customer
          </CheckField>
        ) : null}
        {shown ? <ErrorText>{shown}</ErrorText> : null}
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
