import type { Company } from "@company/shared";
import type { ReactNode } from "react";

/** What each tab of a company gets. */
export interface InTab {
  company: Company;
  /** The tabs themselves, for the place below the bar. */
  tabs: ReactNode;
}
