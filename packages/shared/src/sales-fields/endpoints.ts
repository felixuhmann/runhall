import { z } from "zod";
import { changeSalesSettingsInput } from "../deals/deal.ts";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
import { fieldUse, salesField } from "./field.ts";

export const salesFieldsEndpoints = {
  /** Those of companies, contacts and deals, from the first to the last of each. */
  salesFields: {
    method: "GET",
    path: `${workspacePath}/sales-fields`,
    input: nothing,
    output: z.array(salesField),
  },
  /** How many lose their value when somebody deletes the field, or one of its choices. */
  fieldUses: {
    method: "GET",
    path: `${workspacePath}/sales-fields/:fieldId/uses`,
    input: nothing,
    output: z.array(fieldUse),
  },
  /**
   * For the owner and admins. Answers `stage_exists`, `field_exists` or `choice_exists` when another
   * one has the name, `stage_in_use` when a stage to delete has deals and none is named for them, and
   * `invalid` when it is the only one.
   */
  changeSalesSettings: {
    method: "PATCH",
    path: `${workspacePath}/sales-settings`,
    input: changeSalesSettingsInput,
    output: nothing,
  },
} as const satisfies Endpoints;
