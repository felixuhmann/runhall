import { dealFilter, period } from "@company/shared";
import { createParser, useQueryStates } from "nuqs";

const address = {
  period: createParser({
    parse: (text) => period.safeParse(text).data ?? null,
    serialize: String,
  }).withDefault("twelve_months"),
  /** As in the filter of deals. Without one everyone counts. */
  owner: createParser({
    parse: (text) => dealFilter.shape.owner.element.safeParse(text).data ?? null,
    serialize: String,
  }),
};
export const useReportAddress = () => useQueryStates(address);
