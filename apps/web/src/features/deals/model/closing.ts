import { closeDealInput } from "@company/shared";
import type { Deal, Winning } from "@company/shared";
import { rebase } from "@/lib/rebase";
import { NO_AMOUNT, readAmount, writeAmount } from "./amount.ts";

/** Whether an earlier try, whose answer got lost, already won it as it is asked for now. */
export const isWonAsSent = (
  made: Pick<Deal, "closedOn" | "once" | "monthly" | "startsOn" | "endsOn" | "project">,
  sent: Winning,
) =>
  made.closedOn === sent.on &&
  made.once === sent.once &&
  made.monthly === sent.monthly &&
  made.startsOn === sent.startsOn &&
  made.endsOn === sent.endsOn &&
  (made.project?.id ?? null) === (sent.project.kind === "none" ? null : sent.project.id) &&
  (sent.project.kind !== "new" || made.project?.name === sent.project.name);

/** What becomes of a follow-up of a deal that is won. */
export type Then = Winning["followUps"][number]["then"] | "leave";
/** Without a project there is none to move it to. */
export const thenOf = (kind: Winning["project"]["kind"], chosen: Then = "done"): Then =>
  chosen === "move" && kind === "none" ? "leave" : chosen;

/** What the dialog of a won deal shows, and someone can change. */
export interface WonForm {
  once: string;
  monthly: string;
  on: string;
  startsOn: string;
  endsOn: string;
  /** A new project, one that is there already, or none. */
  kind: Winning["project"]["kind"];
  name: string;
  /** Undefined until someone chooses. Then it is the owner of the deal. */
  leadId: string | null | undefined;
  targetOn: string | null;
  knownId: string | null;
  /** What the project takes over from the deal. */
  withDescription: boolean;
  withLinks: boolean;
}

const textOf = ({ once, monthly, startsOn, endsOn }: Winning["saw"], today: string) => ({
  once: writeAmount(once),
  monthly: writeAmount(monthly),
  startsOn: startsOn ?? today,
  endsOn: endsOn ?? "",
});
const projectOf = ({ projectId }: Winning["saw"]) => ({
  kind: projectId === null ? ("new" as const) : ("known" as const),
  knownId: projectId,
});

/** What the dialog shows before someone types. `name` is that of the deal. */
export const startOfWon = (saw: Winning["saw"], name: string, today: string): WonForm => ({
  ...textOf(saw, today),
  ...projectOf(saw),
  on: today,
  name,
  leadId: undefined,
  targetOn: null,
  withDescription: true,
  withLinks: true,
});

/**
 * The form after someone else changed the deal. Whatever nobody touched follows the deal, and the rest
 * stays as it was typed. The project does so as a whole. `name` is that of the deal.
 */
export function followDeal(
  form: WonForm,
  {
    saw,
    now,
    name,
    today,
  }: Record<"saw" | "now", Winning["saw"]> & { name: string; today: string },
): WonForm {
  const project = projectOf(saw);
  const isProjectTouched =
    form.kind !== project.kind ||
    form.knownId !== project.knownId ||
    form.name !== name ||
    form.leadId !== undefined ||
    form.targetOn !== null;
  return {
    ...form,
    ...rebase(form, textOf(saw, today), textOf(now, today)),
    ...(isProjectTouched ? null : projectOf(now)),
  };
}

export type WonProblems = Partial<
  Record<"on" | "once" | "monthly" | "endsOn" | "name" | "form", string>
>;
/** The amounts as numbers, or what somebody has to look at before they send the form. */
export function readWon(
  { once: typedOnce, monthly: typedMonthly, on, kind, knownId }: WonForm,
  today: string,
): { amounts: Pick<Winning, "once" | "monthly"> } | { problems: WonProblems } {
  const [once, monthly] = [readAmount(typedOnce), readAmount(typedMonthly)];
  if (once === undefined || monthly === undefined) {
    return {
      problems: {
        ...(once === undefined && { once: NO_AMOUNT }),
        ...(monthly === undefined && { monthly: NO_AMOUNT }),
      },
    };
  }
  if (!on || on > today) {
    return { problems: { on: on ? "This day is still to come." : "Enter the day of the answer." } };
  }
  if (kind === "known" && knownId === null) {
    return { problems: { form: "Choose the project, or None." } };
  }
  return { amounts: { once, monthly } };
}

/** What the contract gets as the project. `id` is for a new one. */
export function projectToSend(
  { kind, name, targetOn, knownId, withDescription, withLinks }: WonForm,
  { id, leadId }: { id: string; leadId: string | null },
) {
  switch (kind) {
    case "new":
      return { kind, id, name, leadId, targetOn, withDescription, withLinks };
    case "known":
      return { kind, id: knownId, withLinks };
    case "none":
      return { kind };
  }
}

/** Where the dialog shows what the contract says about the value at this path. */
export function wonFieldOf([first, second]: Array<PropertyKey>): keyof WonProblems {
  if (first === "on" || first === "once" || first === "monthly" || first === "endsOn") {
    return first;
  }
  return second === "name" ? "name" : "form";
}

/** What the form asks for, or what somebody has to look at before they send it. */
export function winningOf(
  form: WonForm,
  today: string,
  {
    ids,
    leadId,
    ...rest
  }: Pick<Winning, "followUps" | "customerFrom" | "saw"> & {
    ids: { request: string; project: string };
    leadId: string | null;
  },
): { winning: Winning } | { problems: WonProblems } {
  const read = readWon(form, today);
  if ("problems" in read) {
    return read;
  }
  const { data, error } = closeDealInput.safeParse({
    to: "won",
    id: ids.request,
    on: form.on,
    ...read.amounts,
    startsOn: form.startsOn || null,
    endsOn: form.endsOn || null,
    project: projectToSend(form, { id: ids.project, leadId }),
    ...rest,
  });
  if (error || data.to !== "won") {
    const issue = error?.issues[0];
    return { problems: { [wonFieldOf(issue?.path ?? [])]: issue?.message } };
  }
  return { winning: data };
}
