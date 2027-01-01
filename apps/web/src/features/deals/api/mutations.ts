import { api } from "@company/shared";
import type {
  ChangeDealInput,
  CloseDealInput,
  CreateDealInput,
  Deal,
  DealSummary,
} from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { editsOf, useChange, useChangeOfMany, useConfirmedChange } from "@/lib/api/use-change";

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

/** The deal goes along with the input, because this waits for the changes of the deal before. */
export function useCloseDeal(workspaceId: string, dealId: string) {
  const { mutateAsync, isPending } = useChange(
    workspaceId,
    ({ id, input }: { id: string; input: CloseDealInput }) =>
      call(api.deals.close, { param: { workspaceId, dealId: id }, json: input }),
    editsOf(dealId),
  );
  return {
    mutateAsync: (input: CloseDealInput) => mutateAsync({ id: dealId, input }),
    isPending,
  };
}

/** For a button of any deal. It waits for the changes of that deal before. */
function useChangeOfADeal(
  workspaceId: string,
  change: (deal: Pick<DealSummary, "id">) => Promise<Deal>,
) {
  const { mutateAsync } = useChangeOfMany(workspaceId, change, ({ id }) => editsOf(id));
  return useMutation({ mutationFn: mutateAsync });
}

export const useReopenDeal = (workspaceId: string) =>
  useChangeOfADeal(workspaceId, ({ id }) =>
    call(api.deals.close, {
      param: { workspaceId, dealId: id },
      json: { to: "open", id: crypto.randomUUID() },
    }),
  );

export const useStartRenewal = (workspaceId: string) =>
  useChangeOfADeal(workspaceId, ({ id }) =>
    call(api.deals.startRenewal, {
      param: { workspaceId, dealId: id },
      json: { id: crypto.randomUUID() },
    }),
  );

export const useTrashDeal = (workspaceId: string, dealId: string) =>
  useConfirmedChange(
    workspaceId,
    (id: string) => call(api.deals.trash, { param: { workspaceId, dealId: id } }),
    dealId,
    editsOf(dealId),
  );
