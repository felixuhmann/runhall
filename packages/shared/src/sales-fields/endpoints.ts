import { z } from "zod";
import { changeSalesSettingsInput } from "../deals/deal.ts";
import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { fieldUse, salesField } from "./field.ts";

const ofField = inWorkspace.extend({ fieldId: id });

export const salesFields = {
  /** Those of companies, contacts and deals, from the first to the last of each. */
  list: {
    method: "GET",
    path: `${workspacePath}/sales-fields`,
    param: inWorkspace,
    response: z.array(salesField),
  },
  /** How many lose their value when somebody deletes the field, or one of its choices. */
  countUses: {
    method: "GET",
    path: `${workspacePath}/sales-fields/:fieldId/uses`,
    param: ofField,
    response: z.array(fieldUse),
  },
  /**
   * For the owner and admins. Answers `stage_exists`, `field_exists` or `choice_exists` when another
   * one has the name, `stage_in_use` when a stage to delete has deals and none is named for them, and
   * `invalid` when it is the only one.
   */
  changeSettings: {
    method: "PATCH",
    path: `${workspacePath}/sales-settings`,
    param: inWorkspace,
    json: changeSalesSettingsInput,
    response: nothing,
  },
} as const satisfies Contracts;
