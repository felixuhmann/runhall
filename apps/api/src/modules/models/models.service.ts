import { budgetUnitOf, CONNECTION_LIMIT, MODEL_LIMIT, modelConnection } from "@company/shared";
import type {
  Budget,
  BudgetUsedUp,
  ConnectionResult,
  DeviceModel,
  ModelChoices,
  ModelConnection,
  ModelSettings,
  OfferedModel,
  PickedModel,
  ProblemCode,
  ReadyHarness,
  SaveConnectionInput,
  ThreadModel,
} from "@company/shared";
import type { LanguageModel } from "ai";
import { openKey, sealKey } from "../../platform/sealed-key.ts";
import type { KeyPlace } from "../../platform/sealed-key.ts";
import type { Reader } from "../../database/database.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { enter, enterAs } from "../../database/gate.ts";
import type { Entry } from "../../database/gate.ts";
import { languageModel, readEndpoint, testEndpoint } from "./endpoint.client.ts";
import { Problem } from "../../platform/problem.ts";
import type { Actor, Runtime } from "../../app/runtime.ts";

interface Target {
  workspaceId: string;
  connectionId: string;
}

type ConnectionRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["models"]["connection"]>>>;

export const budgetOf = ({ budgetUnit: unit, budgetAmount: amount }: ConnectionRow) =>
  unit && amount !== null ? { unit, amount } : null;

const toConnection = async (
  { models }: WorkspaceRecords,
  row: ConnectionRow,
): Promise<ModelConnection> => {
  const { sealedKey, ...connection } = row;
  return modelConnection.parse({
    ...connection,
    hasKey: sealedKey !== null,
    budget: budgetOf(row),
    used: await models.used(connection.id),
  });
};

const describe = ({ id, name, address, models }: ConnectionRow) => ({
  connectionId: id,
  name,
  address,
  models: models.map((model) => model.name),
});

async function existing(records: WorkspaceRecords, connectionId: string): Promise<ConnectionRow> {
  const connection = await records.models.connection(connectionId);
  if (!connection) {
    throw new Problem("not_found");
  }
  return connection;
}

/** The connection to replace, if there is one. A new one needs a free place. */
async function findWithRoom(records: WorkspaceRecords, connectionId: string) {
  const connections = await records.models.connections();
  const connection = connections.find(({ id }) => id === connectionId);
  if (!connection && connections.length >= CONNECTION_LIMIT) {
    throw new Problem("connections_full");
  }
  return connection;
}

export function listModels(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<ModelSettings> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage" },
    async ({ records }) => {
      const connections = [];
      for (const connection of await records.models.connections()) {
        connections.push(await toConnection(records, connection));
      }
      return { connections, default: await records.models.picked() };
    },
  );
}

export function setBudget(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
  budget: Budget | null,
): Promise<ModelConnection> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage", lock: true },
    async ({ records }) => {
      const { name, address, models } = await existing(records, connectionId);
      // Another window may have added a model that is counted the other way.
      if (budget && budget.unit !== budgetUnitOf(models)) {
        throw new Problem("changed_elsewhere");
      }
      await records.models.setBudget(connectionId, budget);
      await records.record(actor.id, {
        kind: "models.budget_changed",
        detail: { connectionId, name, address, isOn: budget !== null },
      });
      return toConnection(records, await existing(records, connectionId));
    },
  );
}

/** The stored key, opened. It opens only for the address and the connection it was sealed for. */
function storedKey(secret: string, place: KeyPlace, sealed: string | null): string | null {
  const key = sealed && openKey(secret, place, sealed);
  if (sealed && !key) {
    throw new Problem("key_required");
  }
  return key;
}

/** What a test was about. If it differs afterwards, the test says nothing about what is stored. */
const tested = ({ address, sealedKey, models }: ConnectionRow) =>
  JSON.stringify([address, sealedKey, models.map(({ name }) => name)]);

export async function saveConnection(
  { database, encryptionSecret, modelFetch }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
  { name, address, key: newKey }: SaveConnectionInput,
): Promise<ConnectionResult> {
  const place = { workspaceId, connectionId, address };
  const request = { userId: actor.id, workspaceId, action: "models.manage" } as const;

  const before = await enter(database, request, ({ records }) =>
    findWithRoom(records, connectionId),
  );
  const key = newKey ?? storedKey(encryptionSecret, place, before?.sealedKey ?? null);
  const isRenamed = newKey === null && before?.address === address;
  const result = isRenamed
    ? { models: [] }
    : await testEndpoint(
        modelFetch,
        { address, key },
        (before?.models ?? []).map((model) => model.name),
      );
  if ("failure" in result) {
    return { saved: false, failure: result.failure };
  }

  return enter(database, { ...request, lock: true }, async ({ records }) => {
    const current = await findWithRoom(records, connectionId);
    // A new connection that is there already came from the same request, sent twice.
    const isChanged = before
      ? !current || tested(current) !== tested(before)
      : (current?.models.length ?? 0) > 0;
    if (isChanged) {
      throw new Problem("changed_elsewhere");
    }
    await records.models.save(connectionId, {
      name,
      address,
      sealedKey: key && sealKey(encryptionSecret, place, key),
    });
    for (const model of result.models) {
      await records.models.saveModel(connectionId, model);
    }
    const connection = await existing(records, connectionId);
    await records.record(actor.id, {
      kind: "models.connection_saved",
      detail: describe(connection),
    });
    return { saved: true, connection: await toConnection(records, connection) };
  });
}

export async function listOffered(
  { database, encryptionSecret, modelFetch }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
): Promise<Array<OfferedModel>> {
  const { address, sealedKey } = await enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage" },
    ({ records }) => existing(records, connectionId),
  );
  const key = storedKey(encryptionSecret, { workspaceId, connectionId, address }, sealedKey);
  const result = await readEndpoint(modelFetch, { address, key });
  // Someone can still type a name, and its test then says what is wrong.
  return "failure" in result
    ? []
    : result.models
        .filter(({ isSuitable }) => isSuitable)
        .map(({ name, title }) => ({ name, title }));
}

export async function addModel(
  { database, encryptionSecret, modelFetch }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
  model: string,
): Promise<ConnectionResult> {
  const request = { userId: actor.id, workspaceId, action: "models.manage" } as const;
  const findWithPlace = async (records: WorkspaceRecords) => {
    const connection = await existing(records, connectionId);
    const isThere = connection.models.some(({ name }) => name === model);
    if (!isThere && connection.models.length >= MODEL_LIMIT) {
      throw new Problem("models_full");
    }
    return { connection, isThere };
  };

  const before = await enter(database, request, async ({ records }) => {
    const { connection, isThere } = await findWithPlace(records);
    return { connection, known: isThere ? await toConnection(records, connection) : null };
  });
  if (before.known) {
    return { saved: true, connection: before.known };
  }
  const { address, sealedKey } = before.connection;
  const key = storedKey(encryptionSecret, { workspaceId, connectionId, address }, sealedKey);
  const result = await testEndpoint(modelFetch, { address, key }, [model]);
  if ("failure" in result) {
    return { saved: false, failure: result.failure };
  }

  return enter(database, { ...request, lock: true }, async ({ records }) => {
    const { connection: stored } = await findWithPlace(records);
    if (stored.address !== address || stored.sealedKey !== sealedKey) {
      throw new Problem("changed_elsewhere");
    }
    for (const each of result.models) {
      await records.models.saveModel(connectionId, each);
    }
    await records.record(actor.id, {
      kind: "models.model_added",
      detail: { connectionId, name: stored.name, address, model },
    });
    const connection = await toConnection(records, await existing(records, connectionId));
    return { saved: true, connection };
  });
}

export function removeModel(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
  model: string,
): Promise<null> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage", lock: true },
    async ({ records }) => {
      const { name, address } = await existing(records, connectionId);
      const { count } = await records.models.removeModel(connectionId, model);
      if (count > 0) {
        await records.record(actor.id, {
          kind: "models.model_removed",
          detail: { connectionId, name, address, model },
        });
      }
      return null;
    },
  );
}

export function removeConnection(
  { database }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
): Promise<null> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage", lock: true },
    async ({ records }) => {
      const connection = await existing(records, connectionId);
      await records.models.remove(connectionId);
      await records.record(actor.id, {
        kind: "models.connection_removed",
        detail: describe(connection),
      });
      return null;
    },
  );
}

export function pickDefaultModel(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  picked: PickedModel,
): Promise<PickedModel> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage", lock: true },
    async ({ records }) => {
      const { connectionId, model } = picked;
      const { name, address, models } = await existing(records, connectionId);
      if (!models.some((offered) => offered.name === model)) {
        throw new Problem("not_found");
      }
      await records.models.pick(picked);
      await records.record(actor.id, {
        kind: "models.default_model_picked",
        detail: { connectionId, name, address, model },
      });
      return picked;
    },
  );
}

/**
 * Runs `work` with the owner's view of the models. Everyone may use them, also a public agent, and
 * only the owner sees them.
 */
async function asOwner<T>(
  { database }: Runtime,
  reader: Reader,
  workspaceId: string,
  work: (models: WorkspaceRecords["models"]) => Promise<T>,
): Promise<T> {
  const ownerId = await enterAs(
    database,
    workspaceId,
    reader,
    async ({ workspace }) => workspace.ownerId,
  );
  return database.inWorkspace({ userId: ownerId, workspaceId }, ({ models }) => work(models));
}

type DeviceRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["devices"]["find"]>>>;

/** What a computer offers and this installation takes. A computer can report anything. */
const offeredBy = ({ harnesses }: Runtime, device: DeviceRow) =>
  device.harnesses.filter(
    (it): it is ReadyHarness => it.state === "ready" && harnesses.includes(it.harness),
  );

export async function listChoices(
  runtime: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<ModelChoices> {
  const reader = { userId: actor.id };
  const devices = await enterAs(runtime.database, workspaceId, reader, ({ records }) =>
    records.devices.all(),
  );
  return asOwner(runtime, reader, workspaceId, async (models) => ({
    endpoints: (await models.connections())
      .filter(({ models: offered }) => offered.length > 0)
      .map(({ id, name, models: offered }) => ({
        id,
        name,
        models: offered.map((model) => model.name),
      })),
    devices: devices.flatMap((device) => {
      const { id, name, isOnline } = device;
      const harnesses = offeredBy(runtime, device);
      return harnesses.length > 0 ? [{ id, name, isOnline, harnesses }] : [];
    }),
    default: await models.picked(),
  }));
}

export interface ModelInUse {
  picked: PickedModel;
  /** What its provider is called. */
  provider: string;
  model: LanguageModel;
  contextWindow: number | null;
  readsPictures: boolean;
  /** How long it may send nothing, in milliseconds. */
  silence: number;
}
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
