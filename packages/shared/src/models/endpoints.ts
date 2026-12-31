import { z } from "zod";
import { nothing, workspacePath } from "../endpoint.ts";
import type { Endpoints } from "../endpoint.ts";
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
import { ownUsage, ownUsageInput, personBudget, spending, spendingInput } from "./spending.ts";

const connectionPath = `${workspacePath}/models/:connectionId` as const;

export const modelsEndpoints = {
  /** For the owner, admins and the person. */
  personBudget: {
    method: "GET",
    path: `${workspacePath}/members/:userId/budget`,
    input: nothing,
    output: personBudget,
  },
  /** Null means no limit. For the owner and admins, also about themselves. */
  setPersonBudget: {
    method: "PUT",
    path: `${workspacePath}/members/:userId/budget`,
    input: z.object({ budget: budget.nullable() }),
    output: personBudget,
  },
  /**
   * What everyone used in a month and in the last 12, for the owner and admins. `not_found` for a
   * person or role that is not there. A POST like every read with an input.
   */
  spending: {
    method: "POST",
    path: `${workspacePath}/spending`,
    input: spendingInput,
    output: spending,
  },
  /** The same about the caller alone. */
  ownUsage: {
    method: "POST",
    path: `${workspacePath}/usage`,
    input: ownUsageInput,
    output: ownUsage,
  },
  /** For everyone in the workspace. */
  modelChoices: {
    method: "GET",
    path: `${workspacePath}/model-choices`,
    input: nothing,
    output: modelChoices,
  },

  modelSettings: {
    method: "GET",
    path: `${workspacePath}/models`,
    input: nothing,
    output: modelSettings,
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
    input: saveConnectionInput,
    output: connectionResult,
  },
  /** Threads on its models need another one afterwards, and so does the default. */
  removeConnection: { method: "DELETE", path: connectionPath, input: nothing, output: nothing },
  /** What the endpoint lists, without models that cannot do the work. Empty when it has no list. */
  offeredModels: {
    method: "GET",
    path: `${connectionPath}/offered`,
    input: nothing,
    output: z.array(offeredModel),
  },
  /** Tests the model and adds it only if it passes. Adding one that is there changes nothing. */
  addModel: {
    method: "POST",
    path: `${connectionPath}/models`,
    input: modelInput,
    output: connectionResult,
  },
  /** The name travels in the body, because it can contain slashes. */
  removeModel: {
    method: "POST",
    path: `${connectionPath}/models/remove`,
    input: modelInput,
    output: nothing,
  },
  setDefaultModel: {
    method: "PUT",
    path: `${workspacePath}/default-model`,
    input: pickedModel,
    output: pickedModel,
  },
  /**
   * Null means no limit. Answers `changed_elsewhere` when the unit is not the one that
   * `budgetUnitOf` its models gives.
   */
  setBudget: {
    method: "PUT",
    path: `${connectionPath}/budget`,
    input: z.object({ budget: budget.nullable() }),
    output: modelConnection,
  },
} as const satisfies Endpoints;
