import { useQueryStates } from "nuqs";
import { noViews, address, dealViews } from "@/features/deals/model/address";
import { useViews } from "@/features/views/parts/use-views";

/** The list that the address names, with the saved views there are. */
export function useDealAddress(saved = noViews) {
  const [written, setWritten] = useQueryStates(address);
  return useViews(dealViews, written, setWritten, saved);
}
