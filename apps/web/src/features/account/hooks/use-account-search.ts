import { useSearchParams } from "react-router";
import { safeNext } from "@/features/account/model/next";

/** What `accountPath` put in the address of the screen that is open. */
export function useAccountSearch() {
  const [search] = useSearchParams();
  return { next: safeNext(search.get("next")), email: search.get("email") };
}
