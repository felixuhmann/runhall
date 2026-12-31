import type {
  BudgetUsedUp,
  DeviceModel,
  PickedModel,
  ProblemCode,
  ThreadModel,
} from "@company/shared";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { openKey } from "../../platform/sealed-key.ts";
import { languageModel } from "./endpoint.client.ts";
import { budgetOf, offeredBy, asOwner } from "./models.service.ts";
import type { ModelInUse } from "./request.client.ts";

/** `deviceTurns` makes the model for it, which itself knows when the device is lost. */
export interface DeviceInUse {
  picked: DeviceModel;
  contextWindow: number | null;
}

type Found<Refusal, InUse = ModelInUse> = { ask: InUse } | { refusal: Refusal };
type Unusable = "model_removed" | "model_failed" | BudgetUsedUp;

export function refuse(refusal: ProblemCode | BudgetUsedUp) {
  if (typeof refusal === "string") {
    return new Problem(refusal);
  }
  return refusal.kind === "budget_used_up"
    ? new Problem(refusal.kind, { provider: refusal.provider })
    : new Problem(refusal.kind, { people: [refusal.person] });
}

/**
 * The one place that decides whether there is room for a request. Needs the view of the owner.
 * `personId` is whom it counts for. Null when nothing asks the model, so that no budget counts.
 */
export async function openModel(
  { encryptionSecret, modelFetch, limits, privateModelOrigins }: Runtime,
  models: WorkspaceRecords["models"],
  workspaceId: string,
  picked: PickedModel,
  personId: string | null,
): Promise<Found<Unusable>> {
  const connection = await models.connection(picked.connectionId);
  const found = connection?.models.find(({ name }) => name === picked.model);
  if (!connection || !found) {
    return { refusal: "model_removed" };
  }
  const { name: provider, address, sealedKey } = connection;
  const place = { workspaceId, connectionId: picked.connectionId, address };
  const key = sealedKey && openKey(encryptionSecret, place, sealedKey);
  if (sealedKey && !key) {
    return { refusal: "model_failed" };
  }
  if (personId !== null) {
    // The person first, because a model of another provider would not help them.
    const own = await models.budgetOf(personId);
    if (own && (await models.usedBy(personId))[own.unit] >= own.amount) {
      return { refusal: { kind: "weekly_budget_used_up", person: own.member.user.name } };
    }
    const budget = budgetOf(connection);
    if (budget && (await models.used(connection.id))[budget.unit] >= budget.amount) {
      return { refusal: { kind: "budget_used_up", provider } };
    }
  }
  return {
    ask: {
      picked,
      provider,
      model: languageModel(modelFetch, { address, key }, picked.model),
      contextWindow: found.contextWindow,
      readsPictures: found.readsPictures,
      silence: privateModelOrigins.includes(new URL(address).origin)
        ? limits.privateSilence
        : limits.silence,
    },
  };
}

interface For {
  /** Whom the request counts for. Null when nothing asks the model. */
  personId: string | null;
  /** The person of an Only me thread. Null for a shared one. */
  privateTo: string | null;
  /** Whether the thread has this model already. It then keeps one that nobody can see for now. */
  isKept: boolean;
}

/**
 * The one place that decides what a thread may run on: a model of the workspace, or a device of its
 * own person that offers this. Works with any view, because it takes the one it needs.
 */
export async function openPlace(
  runtime: Runtime,
  { records, workspace }: Pick<Entry, "records" | "workspace">,
  picked: ThreadModel | null,
  { personId, privateTo, isKept }: For,
): Promise<Found<Unusable, ModelInUse | DeviceInUse>> {
  if (!picked) {
    return { refusal: "model_removed" };
  }
  if (!("deviceId" in picked)) {
    return records.actingAs(workspace.ownerId, () =>
      openModel(runtime, records.models, workspace.id, picked, personId),
    );
  }
  if (privateTo === null) {
    throw new Problem("device_in_shared");
  }
  const device = await records.actingAs(privateTo, () => records.devices.find(picked.deviceId));
  const known = device?.harnesses.find(({ harness }) => harness === picked.harness);
  const isUnsure =
    known?.state === "signed_out" || (known?.state === "ready" && known.models.length === 0);
  if (isKept && isUnsure && runtime.harnesses.includes(picked.harness)) {
    // Its person may have signed in since, or its provider did not list the models. Only the tool itself
    // can find out, and says why if it does not work.
    return { ask: { picked, contextWindow: null } };
  }
  const model =
    device &&
    offeredBy(runtime, device)
      .find(({ harness }) => harness === picked.harness)
      ?.models.find(({ name }) => name === picked.model);
  return model
    ? { ask: { picked, contextWindow: model.contextWindow } }
    : { refusal: "model_removed" };
}

/** Reads a connection without the lock on the access of people, so that Stop never waits for it. */
export const findPlace = (
  runtime: Runtime,
  reader: Reader,
  workspaceId: string,
  picked: ThreadModel | null,
  whose: For,
): Promise<Found<Unusable, ModelInUse | DeviceInUse>> =>
  picked && !("deviceId" in picked)
    ? asOwner(runtime, reader, workspaceId, (models) =>
        openModel(runtime, models, workspaceId, picked, whose.personId),
      )
    : enterAs(runtime.database, workspaceId, reader, (entry) =>
        openPlace(runtime, entry, picked, whose),
      );

/** The model that the owner picked for everyone, for work that counts for `userId`. */
export const findDefaultModel = (
  runtime: Runtime,
  userId: string,
  workspaceId: string,
): Promise<Found<Unusable | "no_model">> =>
  asOwner(runtime, { userId }, workspaceId, async (models) => {
    const picked = await models.picked();
    return picked
      ? openModel(runtime, models, workspaceId, picked, userId)
      : { refusal: "no_model" };
  });
