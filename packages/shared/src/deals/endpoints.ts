import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { closeDealInput, startRenewalInput } from "./closing.ts";
import { changeDealInput, createDealInput, deal } from "./deal.ts";
import { dealList } from "./filter.ts";

const dealPath = `${workspacePath}/deals/:dealId` as const;
const ofDeal = inWorkspace.extend({ dealId: id });

export const deals = {
  list: { method: "GET", path: `${workspacePath}/deals`, param: inWorkspace, response: dealList },
  /**
   * A repeated request gives the deal as it is now. Answers `already_created` when the ID is of one in
   * Trash, and `invalid` when a company, stage, owner, contact or label that it names is not there.
   */
  create: {
    method: "POST",
    path: `${workspacePath}/deals`,
    param: inWorkspace,
    json: createDealInput,
    response: deal,
  },
  read: { method: "GET", path: dealPath, param: ofDeal, response: deal },
  /**
   * Answers `changed_elsewhere` when what it changes is no longer `from`. Choosing what already
   * applies changes nothing. Answers `invalid` as `createDeal` does, `deal_closed` for the stage
   * of one that is won or lost, and `two_customers` when its project has another customer. Whoever becomes the main contact
   * also takes part.
   */
  change: { method: "PATCH", path: dealPath, param: ofDeal, json: changeDealInput, response: deal },
  /**
   * Wins, loses or reopens a deal. A repeated request gives the deal as it is now. Answers
   * `changed_elsewhere` when another request won or lost it before, `two_customers` when the project
   * has another customer, and `invalid` for a day to come and for a project or lead who is not there.
   */
  close: {
    method: "POST",
    path: `${dealPath}/closing`,
    param: ofDeal,
    json: closeDealInput,
    response: deal,
  },
  /**
   * Makes the deal that carries a won one on, or gives the one that does so already. Answers
   * `invalid` when it was not won or has no end.
   */
  startRenewal: {
    method: "POST",
    path: `${dealPath}/renewal`,
    param: ofDeal,
    json: startRenewalInput,
    response: deal,
  },
  /** Moves the deal to Trash. */
  trash: { method: "DELETE", path: dealPath, param: ofDeal, response: nothing },
  /** Answers `company_in_trash` when its company has to come back first. */
  restore: { method: "POST", path: `${dealPath}/restore`, param: ofDeal, response: deal },
} as const satisfies Contracts;
