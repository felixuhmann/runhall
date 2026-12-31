import type { When } from "@company/shared";
import type { ReactNode } from "react";

/** What the fields of each kind of start get. */
export interface StartProps<On extends When["on"]> {
  start: Extract<When, { on: On }>;
  /** The control that says which kind this is. It stands before the rest. */
  kind: ReactNode;
  onChange: (start: When) => void;
}
