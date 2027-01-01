import { closeDealInput, sawOf } from "@company/shared";
import type { Deal, DealSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useCustomer } from "@/features/customers/parts/company-picker";
import { useClosing } from "@/features/deals/hooks/use-closing";
import { useFollowUps } from "@/features/deals/hooks/use-follow-ups";
import {
  followDeal,
  isWonAsSent,
  projectToSend,
  readWon,
  startOfWon,
  thenOf,
  wonFieldOf,
} from "@/features/deals/model/closing";
import type { Then, WonForm, WonProblems } from "@/features/deals/model/closing";
import { projectPath } from "@/features/projects/model/address";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useFormDraft } from "@/hooks/use-form-draft";
import { useShell, useToday } from "@/hooks/use-shell";

/** The form that wins a deal: what it holds, what is wrong with it, and what sends it. */
export function useWinDeal(deal: DealSummary, onClose: () => void) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const today = useToday();
  const { data: people } = useQuery(peopleQuery(workspace.id));
  const followUps = useFollowUps().followUps.get(deal.id) ?? [];
  const { company } = useCustomer(deal.company.id);
  // The same for every try, so that sending again after a lost answer wins it once.
  const [ids] = useState(() => ({ request: crypto.randomUUID(), project: crypto.randomUUID() }));
  /** What this replaces. It stays when the deal behind the dialog changes, so that nobody misses that. */
  const [saw, setSaw] = useState(() => sawOf(deal));
  const [form, setForm] = useState(() => startOfWon(saw, deal.name, today));
  const [makeCustomer, setMakeCustomer] = useState(true);
  const [then, setThen] = useState<Record<number, Then>>({});
  const [isTouched, setIsTouched] = useState(false);
  const [wrong, setWrong] = useState<WonProblems>({});
  const { close, isPending, problem, setProblem } = useClosing(deal, (now) => {
    if (now.state === "open") {
      const next = sawOf(now);
      // Someone can choose something while this loads, so it follows the form as it is by then.
      setForm((current) => followDeal(current, { saw, now: next, name: deal.name, today }));
      setSaw(next);
    }
  });
  const draft = useFormDraft(isTouched, "", isPending);
  const isNew = company?.relationship === "prospect" || company?.relationship === "former_customer";
  const owner = people?.members.find(({ userId }) => userId === deal.owner?.userId);
  const leadId = form.leadId === undefined ? (owner?.userId ?? me.user.id) : form.leadId;

  const say = (made: Deal) => {
    const opened = made.project;
    toast.success(`${made.name} is won.`, {
      ...(opened && {
        action: {
          label: "Open project",
          onClick: () =>
            void navigate(projectPath(workspace.id, { kind: "project", id: opened.id })),
        },
      }),
    });
  };
  const submit = async () => {
    const read = readWon(form, today);
    if ("problems" in read) {
      setWrong(read.problems);
      return;
    }
    const { data, error } = closeDealInput.safeParse({
      to: "won",
      id: ids.request,
      on: form.on,
      ...read.amounts,
      startsOn: form.startsOn || null,
      endsOn: form.endsOn || null,
      project: projectToSend(form, { id: ids.project, leadId }),
      followUps: followUps.flatMap(({ number }) => {
        const chosen = thenOf(form.kind, then[number]);
        return chosen === "leave" ? [] : { number, then: chosen };
      }),
      customerFrom: isNew && makeCustomer ? company.relationship : null,
      saw,
    });
    if (error || data.to !== "won") {
      const issue = error?.issues[0];
      setWrong({ [wonFieldOf(issue?.path ?? [])]: issue?.message });
      return;
    }
    setWrong({});
    const made = await close(data);
    if (!made) {
      return;
    }
    draft.set(false);
    onClose();
    if (isWonAsSent(made, data)) {
      say(made);
    } else {
      toast.info(`An earlier try already won ${made.name}, before you changed this. Look at it.`);
    }
  };
  return {
    form,
    leadId,
    /** For what someone types, which has to be saved or given up before the dialog closes. */
    write: (next: Partial<WonForm>) => {
      setIsTouched(true);
      setForm((current) => ({ ...current, ...next }));
    },
    /** For what someone chooses. */
    choose: (next: Partial<WonForm>) => {
      setForm((current) => ({ ...current, ...next }));
    },
    chooseKind: (kind: WonForm["kind"]) => {
      setForm((current) => ({ ...current, kind }));
      setProblem(null);
      setWrong({});
    },
    followUps,
    thenOf: (number: number) => thenOf(form.kind, then[number]),
    setThen: (number: number, chosen: Then) => {
      setThen((current) => ({ ...current, [number]: chosen }));
    },
    /** Whether the company is no customer yet, and whether this makes it one. */
    isNew,
    makeCustomer,
    setMakeCustomer,
    today,
    wrong,
    problem: wrong.form ?? problem,
    draft,
    isPending,
    submit,
  };
}
export type WinDeal = ReturnType<typeof useWinDeal>;
