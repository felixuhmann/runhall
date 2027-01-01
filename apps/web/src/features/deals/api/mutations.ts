import { api } from "@company/shared";
import type {
  ChangeDealInput,
  CloseDealInput,
  CreateDealInput,
  DealSummary,
} from "@company/shared";
import { call } from "@/lib/api/call";
import { editsOf, useChange, useChangeOfMany } from "@/lib/api/use-change";

export const changeDeal = (workspaceId: string, dealId: string, input: ChangeDealInput) =>
  call(api.deals.change, { param: { workspaceId, dealId }, json: input });

/** Changes deals in a list. Those of one deal go one after another, also with its own screen. */
export const useChangeDeal = (workspaceId: string) =>
  useChangeOfMany(
    workspaceId,
    ({ deal, input }: { deal: Pick<DealSummary, "id">; input: ChangeDealInput }) =>
      changeDeal(workspaceId, deal.id, input),
    ({ deal }) => editsOf(deal.id),
  );

export const useCreateDeal = (workspaceId: string) =>
  useChange(workspaceId, (input: CreateDealInput) =>
    call(api.deals.create, { param: { workspaceId }, json: input }),
  );

export const useCloseDeal = (workspaceId: string, dealId: string) =>
  useChange(workspaceId, (input: CloseDealInput) =>
    call(api.deals.close, { param: { workspaceId, dealId }, json: input }),
  );

export const useReopenDeal = (workspaceId: string) =>
  useChange(workspaceId, (deal: Pick<DealSummary, "id">) =>
    call(api.deals.close, {
      param: { workspaceId, dealId: deal.id },
      json: { to: "open", id: crypto.randomUUID() },
    }),
  );

export const useStartRenewal = (workspaceId: string) =>
  useChange(workspaceId, (deal: Pick<DealSummary, "id">) =>
    call(api.deals.startRenewal, {
      param: { workspaceId, dealId: deal.id },
      json: { id: crypto.randomUUID() },
    }),
  );

export const useTrashDeal = (workspaceId: string, dealId: string) =>
  useChange(workspaceId, () => call(api.deals.trash, { param: { workspaceId, dealId } }));
