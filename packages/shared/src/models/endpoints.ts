import { z } from "zod";
import { inWorkspace, nothing, workspacePath } from "../endpoint.ts";
import type { Contracts } from "../endpoint.ts";
import { id } from "../primitives.ts";
import { budget } from "./budget.ts";
import {
  connectionResult,
  modelChoices,
  modelConnection,
  modelInput,
  modelSettings,
  offeredModel,
  pickedModel,
  saveConnectionInput,
} from "./model.ts";
import {
  ownUsage,
  ownUsageInput,
  personBudget,
  spending as spendingReport,
  spendingInput,
} from "./spending.ts";

const connectionPath = `${workspacePath}/models/:connectionId` as const;
const ofMember = inWorkspace.extend({ userId: id });
const ofConnection = inWorkspace.extend({ connectionId: id });

export const models = {
  /** For everyone in the workspace. */
  listChoices: {
    method: "GET",
    path: `${workspacePath}/model-choices`,
    param: inWorkspace,
    response: modelChoices,
  },

  readSettings: {
    method: "GET",
    path: `${workspacePath}/models`,
    param: inWorkspace,
    response: modelSettings,
  },
  /**
   * Asks the endpoint first, and saves only if it answers. Another address or key also has to pass
   * the test of every model on the connection. The client picks the ID, so repeating the request
   * does the same again. Answers `key_required` when the stored key cannot be kept, because the
   * address is new or the key no longer opens.
   */
  saveConnection: {
    method: "PUT",
    path: connectionPath,
    param: ofConnection,
    json: saveConnectionInput,
    response: connectionResult,
  },
  /** Threads on its models need another one afterwards, and so does the default. */
  removeConnection: {
    method: "DELETE",
    path: connectionPath,
    param: ofConnection,
    response: nothing,
  },
  /** What the endpoint lists, without models that cannot do the work. Empty when it has no list. */
  listOffered: {
    method: "GET",
    path: `${connectionPath}/offered`,
    param: ofConnection,
    response: z.array(offeredModel),
  },
  /** Tests the model and adds it only if it passes. Adding one that is there changes nothing. */
  add: {
    method: "POST",
    path: `${connectionPath}/models`,
    param: ofConnection,
    json: modelInput,
    response: connectionResult,
  },
  /** The name travels in the body, because it can contain slashes. */
  remove: {
    method: "POST",
    path: `${connectionPath}/models/remove`,
    param: ofConnection,
    json: modelInput,
    response: nothing,
  },
  setDefault: {
    method: "PUT",
    path: `${workspacePath}/default-model`,
    param: inWorkspace,
    json: pickedModel,
    response: pickedModel,
  },
  /**
   * Null means no limit. Answers `changed_elsewhere` when the unit is not the one that
   * `budgetUnitOf` its models gives.
   */
  setBudget: {
    method: "PUT",
    path: `${connectionPath}/budget`,
    param: ofConnection,
    json: z.object({ budget: budget.nullable() }),
    response: modelConnection,
  },
} as const satisfies Contracts;

export const spending = {
  /** For the owner, admins and the person. */
  readPersonBudget: {
    method: "GET",
    path: `${workspacePath}/members/:userId/budget`,
    param: ofMember,
    response: personBudget,
  },
  /** Null means no limit. For the owner and admins, also about themselves. */
  setPersonBudget: {
    method: "PUT",
    path: `${workspacePath}/members/:userId/budget`,
    param: ofMember,
    json: z.object({ budget: budget.nullable() }),
    response: personBudget,
  },
  /**
   * What everyone used in a month and in the last 12, for the owner and admins. `not_found` for a
   * person or role that is not there. A POST like every read with an input.
   */
  read: {
    method: "POST",
    path: `${workspacePath}/spending`,
    param: inWorkspace,
    json: spendingInput,
    response: spendingReport,
  },
  /** The same about the caller alone. */
  readOwn: {
    method: "POST",
    path: `${workspacePath}/usage`,
    param: inWorkspace,
    json: ownUsageInput,
    response: ownUsage,
  },
} as const satisfies Contracts;
