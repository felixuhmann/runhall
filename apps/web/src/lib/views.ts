import { uuid } from "@company/shared";
import type { SavedView } from "@company/shared";
import { createParser, parseAsInteger } from "nuqs";
import { useMemo } from "react";

export const parseAsId = createParser<string | null>({
  parse: (text) => uuid.safeParse(text).data ?? null,
  serialize: String,
});

/** What the address of every list has that can be saved as a view. */
export const viewAddress = {
  /** The ID of a saved view. Alone it stands for the view as it is now. */
  saved: parseAsId,
  /** The revision that someone began to change. Then everything else here is what they chose. */
  edit: parseAsInteger,
};
interface ViewAddress {
  saved: string | null;
  edit: number | null;
}

/** The saved views of one kind. `usual` is an empty address, and `keep` reads what a view keeps of one. */
export function viewsOf<Address extends ViewAddress, View extends SavedView>(
  usual: Address,
  keep: (shown: Address) => Pick<View, "kind" | "settings">,
) {
  return {
    keep,

    /** What an address shows, or null for a saved view that is not among these. */
    resolve(written: Address, views: Array<View>): Address | null {
      const { saved, edit } = written;
      if (saved === null || edit !== null) {
        return written;
      }
      const view = views.find(({ id }) => id === saved);
      return view ? { ...usual, ...view.settings, saved } : null;
    },

    /** With the first change to a saved view the address holds all of what it showed. */
    changeOf: (shown: Address, next: Partial<Address>, view: View | undefined): Partial<Address> =>
      view && shown.edit === null ? { ...shown, ...next, edit: view.revision } : next,

    reset: (written: Address): Partial<Address> => ({ ...usual, saved: written.saved }),

    /**
     * Once `sent` is saved as `revision` the address stands for the view again. What someone changed
     * while that was on its way stays theirs.
     */
    afterUpdate: (written: Address, sent: Address, revision: number): Partial<Address> =>
      JSON.stringify(keep(written)) === JSON.stringify(keep(sent))
        ? { ...usual, saved: written.saved }
        : { ...written, edit: revision },
  };
}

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

/** A saved view without changes is named by its ID alone, so that a link shows what it is by then. */
export const linked = <Address extends ViewAddress>(shown: Partial<Address>) =>
  shown.saved && !shown.edit ? { saved: shown.saved } : shown;
