import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { closeDealInput, startRenewalInput } from "./closing.ts";
import { changeDealInput, createDealInput, deal } from "./deal.ts";
import { dealList } from "./filter.ts";

const dealPath = `${workspacePath}/deals/:dealId` as const;

export const dealsEndpoints = {
  deals: { method: "GET", path: `${workspacePath}/deals`, input: nothing, output: dealList },
  /**
   * A repeated request gives the deal as it is now. Answers `already_created` when the ID is of one in
   * Trash, and `invalid` when a company, stage, owner, contact or label that it names is not there.
   */
  createDeal: {
    method: "POST",
    path: `${workspacePath}/deals`,
    input: createDealInput,
    output: deal,
  },
  deal: { method: "GET", path: dealPath, input: nothing, output: deal },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `invalid` as `createDeal` does, `deal_closed` for the stage
   * of one that is won or lost, and `two_customers` when its project has another customer. Whoever becomes the main contact
   * also takes part.
   */
  changeDeal: { method: "PATCH", path: dealPath, input: changeDealInput, output: deal },
  /**
   * Wins, loses or reopens a deal. A repeated request gives the deal as it is now. Answers
   * `changed_elsewhere` when another request won or lost it before, `two_customers` when the project
   * has another customer, and `invalid` for a day to come and for a project or lead who is not there.
   */
  closeDeal: {
    method: "POST",
    path: `${dealPath}/closing`,
    input: closeDealInput,
    output: deal,
  },
  /**
   * Makes the deal that carries a won one on, or gives the one that does so already. Answers
   * `invalid` when it was not won or has no end.
   */
  startRenewal: {
    method: "POST",
    path: `${dealPath}/renewal`,
    input: startRenewalInput,
    output: deal,
  },
  /** Moves the deal to Trash. */
  trashDeal: { method: "DELETE", path: dealPath, input: nothing, output: nothing },
  /** Answers `company_in_trash` when its company has to come back first. */
  restoreDeal: { method: "POST", path: `${dealPath}/restore`, input: nothing, output: deal },
} as const satisfies Endpoints;
