import type { ChangeSalesSettingsInput, DealStage } from "@company/shared";
import { byPerson } from "../repositories/actor-records.ts";
import type { Signer } from "../repositories/actor-records.ts";
import { differs } from "./customers.ts";
import { enter } from "./gate.ts";
import type { Entry } from "./gate.ts";
import { Problem } from "./problem.ts";
import type { Actor, Runtime } from "./runtime.ts";

const isSame = (one: Array<string>, other: Array<string>) =>
  one.length === other.length && one.every((id, index) => id === other[index]);
const checkName = (stages: Array<DealStage>, id: string, name: string) => {
  if (stages.some((it) => it.id !== id && it.name.toLowerCase() === name.toLowerCase())) {
    throw new Problem("stage_exists");
  }
};

/**
 * What saves a change of the stages or the currency, or null when it is so already. Before that it
 * writes nothing. Needs the workspace alone.
 */
export async function planSalesSettings(
  { records, workspace }: Pick<Entry, "records" | "workspace">,
  input: ChangeSalesSettingsInput,
): Promise<((by: Signer) => Promise<void>) | null> {
  const stages = await records.stages.all();
  switch (input.change) {
    case "currency":
      return differs(workspace.currency, input.from, input.to)
        ? async () => {
            await records.edit({ currency: input.to });
          }
        : null;
    case "addStage":
      if (stages.some(({ id }) => id === input.id)) {
        return null;
      }
      checkName(stages, input.id, input.name);
      return () => records.stages.add(input);
    case "renameStage": {
      const stage = stages.find(({ id }) => id === input.id);
      if (!stage) {
        throw new Problem("not_found");
      }
      if (!differs(stage.name, input.from, input.to)) {
        return null;
      }
      checkName(stages, input.id, input.to);
      return () => records.stages.rename(input.id, input.to);
    }
    case "orderStages": {
      const now = stages.map(({ id }) => id);
      if (isSame(now, input.to)) {
        return null;
      }
      if (!isSame(now, input.from)) {
        throw new Problem("changed_elsewhere");
      }
      if (!isSame(now.toSorted(), input.to.toSorted())) {
        throw new Problem("invalid");
      }
      return () => records.stages.order(input.to);
    }
    case "deleteStage": {
      const stage = stages.find(({ id }) => id === input.id);
      if (!stage) {
        return null;
      }
      const others = stages.filter(({ id }) => id !== input.id);
      if (input.to === null && (await records.stages.dealCount(input.id)) > 0) {
        throw new Problem("stage_in_use");
      }
      // Those in Trash go somewhere too.
      const next = input.to === null ? others[0] : others.find(({ id }) => id === input.to);
      if (!next) {
        throw new Problem("invalid");
      }
      return (by) => records.stages.remove(by, stage, next);
    }
  }
}

export const changeSalesSettings = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  input: ChangeSalesSettingsInput,
): Promise<null> =>
  enter(
    database,
    { userId: actor.id, workspaceId, action: "workspace.edit", lock: true },
    async (entry) => {
      const save = await planSalesSettings(entry, input);
      await save?.(byPerson(actor));
      return null;
    },
  );
