import type { CreateDealInput } from "@company/shared";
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
