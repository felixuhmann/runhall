import type { ArrangedGroup } from "@company/shared";
import type { IssueAddress } from "@/features/issues/model/address";
import { useFocused } from "@/hooks/use-focused";
import { useShown } from "@/hooks/use-shown";

/** So many columns of a board fill a wide screen. Those after them draw their cards as they come near. */
const NEAR = 8;

/** A list counts what it draws as one part, and a board for each column. */
export const LIST = "list";

/** Which issues are drawn, and the one that the keyboard is on. */
export function useIssueRows(groups: Array<ArrangedGroup>, address: IssueAddress) {
  const isBoard = address.layout === "board";
  const far = new Set(isBoard ? groups.slice(NEAR).map(({ key }) => key) : []);
  const shown = useShown(JSON.stringify(address), isBoard ? 50 : 100, far);
  const { main, focused, move } = useFocused(
    groups,
    ({ issues }) => issues,
    (group, index, above) => {
      if (isBoard) {
        shown.reveal(group.key, index);
      } else {
        shown.reveal(LIST, above + index);
      }
    },
  );
  return { shown, main, focused, move };
}
