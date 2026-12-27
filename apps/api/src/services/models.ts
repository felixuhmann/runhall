import { CONNECTION_LIMIT, MODEL_LIMIT, modelSettings } from "@company/shared";
import type {
  Budget,
  ConnectionResult,
  ModelChoices,
  ModelConnection,
  ModelSettings,
  OfferedModel,
  PickedModel,
  SaveConnectionInput,
} from "@company/shared";
import type { LanguageModel } from "ai";
import { openKey, sealKey } from "../domain/sealed-key.ts";
import type { KeyPlace } from "../domain/sealed-key.ts";
import type { Reader } from "../repositories/database.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter, enterAs } from "./gate.ts";
import { languageModel, readEndpoint, testEndpoint } from "./model-endpoint.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  connectionId: string;
}

type ConnectionRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["models"]["connection"]>>>;

const toConnection = ({ sealedKey, models, ...connection }: ConnectionRow): ModelConnection => ({
  ...connection,
  hasKey: sealedKey !== null,
  models: models.map(({ name, reportsCost, readsPictures }) => ({
    name,
    reportsCost,
    readsPictures,
  })),
});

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

const settingsOf = async ({ models }: WorkspaceRecords): Promise<ModelSettings> =>
  modelSettings.parse({
    connections: (await models.connections()).map(toConnection),
    default: await models.picked(),
    budget: await models.budget(),
    used: await models.used(),
  });

export function listModels(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<ModelSettings> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage" },
    ({ records }) => settingsOf(records),
  );
}

export function setBudget(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  budget: Budget | null,
): Promise<ModelSettings> {
  return enter(
    database,
    { userId: actor.id, workspaceId, action: "models.manage", lock: true },
    async ({ records }) => {
      const { models } = records;
      const picked = await models.picked();
      const connection = picked && (await models.connection(picked.connectionId));
      const model = connection?.models.find(({ name }) => name === picked?.model);
      // Another window may have picked a model that is counted the other way.
      if (budget && budget.unit !== (model?.reportsCost ? "usd" : "tokens")) {
        throw new Problem("changed_elsewhere");
      }
      await models.setBudget(budget);
      await records.record(actor.id, {
        kind: "models.budget_changed",
        detail: { isOn: budget !== null },
      });
      return settingsOf(records);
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
    return { saved: true, connection: toConnection(connection) };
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

  const before = await enter(database, request, ({ records }) => findWithPlace(records));
  if (before.isThere) {
    return { saved: true, connection: toConnection(before.connection) };
  }
  const { address, sealedKey } = before.connection;
  const key = storedKey(encryptionSecret, { workspaceId, connectionId, address }, sealedKey);
  const result = await testEndpoint(modelFetch, { address, key }, [model]);
  if ("failure" in result) {
    return { saved: false, failure: result.failure };
  }

  return enter(database, { ...request, lock: true }, async ({ records }) => {
    const { connection } = await findWithPlace(records);
    if (connection.address !== address || connection.sealedKey !== sealedKey) {
      throw new Problem("changed_elsewhere");
    }
    for (const each of result.models) {
      await records.models.saveModel(connectionId, each);
    }
    await records.record(actor.id, {
      kind: "models.model_added",
      detail: { connectionId, name: connection.name, address, model },
    });
    return { saved: true, connection: toConnection(await existing(records, connectionId)) };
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

export const listChoices = (runtime: Runtime, actor: Actor, workspaceId: string) =>
  asOwner(runtime, { userId: actor.id }, workspaceId, async (models): Promise<ModelChoices> => ({
    endpoints: (await models.connections())
      .filter(({ models: offered }) => offered.length > 0)
      .map(({ id, name, models: offered }) => ({
        id,
        name,
        models: offered.map((model) => model.name),
      })),
    default: await models.picked(),
  }));

export interface ModelInUse {
  picked: PickedModel;
  model: LanguageModel;
  contextWindow: number | null;
  readsPictures: boolean;
  /** How long it may send nothing, in milliseconds. */
  silence: number;
}

export const isSame = (one: PickedModel, other: PickedModel) =>
  one.connectionId === other.connectionId && one.model === other.model;

type Found<Refusal> = { ask: ModelInUse } | { refusal: Refusal };
type Unusable = "model_removed" | "model_failed" | "budget_used_up";

export async function openModel(
  { encryptionSecret, modelFetch, limits, privateModelOrigins }: Runtime,
  models: WorkspaceRecords["models"],
  workspaceId: string,
  picked: PickedModel,
  isFree = false,
): Promise<Found<Unusable>> {
  const connection = await models.connection(picked.connectionId);
  const found = connection?.models.find(({ name }) => name === picked.model);
  if (!connection || !found) {
    return { refusal: "model_removed" };
  }
  const { address, sealedKey } = connection;
  const place = { workspaceId, connectionId: picked.connectionId, address };
  const key = sealedKey && openKey(encryptionSecret, place, sealedKey);
  if (sealedKey && !key) {
    return { refusal: "model_failed" };
  }
  const [budget, used] = [await models.budget(), await models.used()];
  if (!isFree && budget && used[budget.unit] >= budget.amount) {
    return { refusal: "budget_used_up" };
  }
  return {
    ask: {
      picked,
      model: languageModel(modelFetch, { address, key }, picked.model),
      contextWindow: found.contextWindow,
      readsPictures: found.readsPictures,
      silence: privateModelOrigins.includes(new URL(address).origin)
        ? limits.privateSilence
        : limits.silence,
    },
  };
}

/**
 * A model that someone picked, or why nobody can use it right now. `isFree` is for a thread that
 * opens with words for a teammate: it keeps this model and asks it nothing, so no budget counts.
 */
export const findModel = (
  runtime: Runtime,
  reader: Reader,
  workspaceId: string,
  picked: PickedModel | null,
  isFree = false,
): Promise<Found<Unusable>> =>
  asOwner(runtime, reader, workspaceId, async (models) =>
    picked ? openModel(runtime, models, workspaceId, picked, isFree) : { refusal: "model_removed" },
  );

/** The model that the owner picked for everyone. */
export const findDefaultModel = (
  runtime: Runtime,
  reader: Reader,
  workspaceId: string,
): Promise<Found<Unusable | "no_model">> =>
  asOwner(runtime, reader, workspaceId, async (models) => {
    const picked = await models.picked();
    return picked ? openModel(runtime, models, workspaceId, picked) : { refusal: "no_model" };
  });
