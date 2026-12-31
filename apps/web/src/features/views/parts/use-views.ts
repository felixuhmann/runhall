import type { SavedView } from "@company/shared";
import { useMemo } from "react";
import type { ViewAddress, viewsOf } from "@/features/views/model/views";

/** The list that an address names, with the saved views there are. */
export function useViews<Address extends ViewAddress, View extends SavedView>(
  list: ReturnType<typeof viewsOf<Address, View>>,
  written: Address,
  setWritten: (
    next: Partial<Address> | ((now: Address) => Partial<Address>),
  ) => Promise<URLSearchParams>,
  views: Array<View>,
) {
  const shown = useMemo(() => list.resolve(written, views), [list, written, views]);
  const savedView = views.find(({ id }) => id === written.saved);
  /** Of a saved view that is not there, or not yet, this has only the ID. */
  const address = shown ?? written;
  return {
    address,
    isThere: shown !== null,
    savedView,
    keep: () => list.keep(address),
    change: (next: Partial<Address>) => {
      if (shown) {
        void setWritten(list.changeOf(shown, next, savedView));
      }
    },
    reset: () => {
      void setWritten(list.reset(written));
    },
    /** What was sent is what the list showed then. */
    finishUpdate: (revision: number) => {
      void setWritten((now) => list.afterUpdate(now, address, revision));
    },
  };
}
