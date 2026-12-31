import type { CreateDealInput, Deal } from "@company/shared";
import type { DealAddress } from "./address.ts";

type NewDeal = Omit<CreateDealInput, "id">;
/** All but its ID, which whoever sends it makes. */
export const newDeal = (
  known: Pick<NewDeal, "stageId" | "companyId"> & Partial<NewDeal>,
): NewDeal => ({
  name: "",
  description: "",
  ownerId: null,
  once: null,
  monthly: null,
  closesOn: null,
  source: null,
  sentById: null,
  contactIds: [],
  labelIds: [],
  ...known,
});

const only = <Value extends string>([first, ...others]: Array<Value | "none">): Value | null =>
  first === undefined || first === "none" || others.length > 0 ? null : first;
/** What a deal that is added in a list starts with, so that it shows up there. */
export function dealStartIn(shown: DealAddress, userId: string) {
  const label = only(shown.label);
  const [chosen = "me", ...others] = shown.owner;
  const owner = shown.view === "mine" || others.length > 0 ? "me" : chosen;
  return {
    ownerId: owner === "none" ? null : owner === "me" ? userId : owner,
    companyId: only(shown.company),
    stageId: only(shown.stage),
    source: only(shown.source),
    labelIds: label === null ? [] : [label],
  };
}

export const isDealAsSent = (made: Deal, sent: CreateDealInput) =>
  made.name === sent.name &&
  made.description === sent.description &&
  made.company.id === sent.companyId &&
  made.stage.id === sent.stageId &&
  (made.owner?.userId ?? null) === sent.ownerId &&
  made.once === sent.once &&
  made.monthly === sent.monthly &&
  made.closesOn === sent.closesOn &&
  made.source === sent.source &&
  (made.mainContact?.id ?? null) === (sent.contactIds[0] ?? null) &&
  made.labels.length === sent.labelIds.length &&
  made.labels.every(({ id }) => sent.labelIds.includes(id));
