import { CONNECTION_LIMIT, modelSettings } from "@company/shared";
import type {
  AskModel,
  Budget,
  ModelConnection,
  ModelSettings,
  SaveConnectionInput,
  SaveConnectionResult,
} from "@company/shared";
import { openKey, sealKey } from "../domain/sealed-key.ts";
import type { WorkspaceRecords } from "../repositories/workspace-records.ts";
import { enter } from "./gate.ts";
import { languageModel, listContextWindows, testModel } from "./model-endpoint.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

interface Target {
  workspaceId: string;
  connectionId: string;
}

type ConnectionRow = NonNullable<Awaited<ReturnType<WorkspaceRecords["models"]["connection"]>>>;

const toConnection = ({ sealedKey, ...connection }: ConnectionRow): ModelConnection => ({
  ...connection,
  hasKey: sealedKey !== null,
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
    ask: await models.picked(),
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

export async function saveConnection(
  { database, encryptionSecret, modelFetch }: Runtime,
  actor: Actor,
  { workspaceId, connectionId }: Target,
  { name, address, key: newKey, models }: SaveConnectionInput,
): Promise<SaveConnectionResult> {
  const place = { workspaceId, connectionId, address };
  const request = { userId: actor.id, workspaceId, action: "models.manage" } as const;

  const before = await enter(database, request, ({ records }) =>
    findWithRoom(records, connectionId),
  );
  const sealed = before?.sealedKey ?? null;
  // A key opens for the address it was sealed for, so this also refuses to send it to a new one.
  const key = newKey ?? (sealed && openKey(encryptionSecret, place, sealed));
  if (sealed && !key) {
    throw new Problem("key_required");
  }

  const endpoint = { address, key };
  const results = await Promise.all(
    models.map((model) => testModel(modelFetch, endpoint, model.name)),
  );
  const failures = results.flatMap((result) => ("failure" in result ? [result.failure] : []));
  if (failures.length > 0) {
    return { saved: false, failures };
  }
  const listed = models.some(({ contextWindow }) => contextWindow === null)
    ? await listContextWindows(modelFetch, endpoint)
    : new Map<string, number>();

  return enter(database, { ...request, lock: true }, async ({ records }) => {
    const current = await findWithRoom(records, connectionId);
    const isRemoved = before && !current;
    if (isRemoved || (newKey === null && (current?.sealedKey ?? null) !== sealed)) {
      throw new Problem("changed_elsewhere");
    }
    await records.models.save(connectionId, {
      name,
      address,
      sealedKey: key && sealKey(encryptionSecret, place, key),
      models: models.map((model, index) => {
        const result = results[index];
        return {
          name: model.name,
          contextWindow: model.contextWindow ?? listed.get(model.name) ?? null,
          reportsCost: result !== undefined && "reportsCost" in result && result.reportsCost,
        };
      }),
    });
    const connection = await existing(records, connectionId);
    await records.record(actor.id, {
      kind: "models.connection_saved",
      detail: describe(connection),
    });
    return { saved: true, connection: toConnection(connection) };
  });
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

export function pickAskModel(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  picked: AskModel,
): Promise<AskModel> {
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
        kind: "models.ask_model_picked",
        detail: { connectionId, name, address, model },
      });
      return picked;
    },
  );
}

export async function findAskModel(
  { database, encryptionSecret, modelFetch, modelTimes, privateModelOrigins }: Runtime,
  userId: string,
  workspaceId: string,
) {
  const ownerId = await enter(
    database,
    { userId, workspaceId },
    async ({ workspace }) => workspace.ownerId,
  );
  // Row-level security shows connections to the owner only, and everyone may use the picked one.
  return database.inWorkspace({ userId: ownerId, workspaceId }, async ({ models }) => {
    const picked = await models.picked();
    const connection = picked && (await models.connection(picked.connectionId));
    if (!connection) {
      return null;
    }
    const { address, sealedKey } = connection;
    const place = { workspaceId, connectionId: picked.connectionId, address };
    const key = sealedKey && openKey(encryptionSecret, place, sealedKey);
    if (sealedKey && !key) {
      return null;
    }
    const [budget, used] = [await models.budget(), await models.used()];
    return {
      name: picked.model,
      model: languageModel(modelFetch, { address, key }, picked.model),
      contextWindow:
        connection.models.find(({ name }) => name === picked.model)?.contextWindow ?? null,
      silence: privateModelOrigins.includes(new URL(address).origin)
        ? modelTimes.privateSilence
        : modelTimes.silence,
      isBudgetUsedUp: budget !== null && used[budget.unit] >= budget.amount,
    };
  });
}
