import { planUsage } from "@company/shared";
import type { PlanPeriod, PlanUsage } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { enter } from "../../database/gate.ts";
import { barsOf } from "../models/plan-usage.rules.ts";
import { costOf } from "../models/prices.rules.ts";

/** What someone used of their own plans here, and what is left of them. Nobody else can ask for it. */
export async function readPlanUsage(
  { database, prices: readPrices }: Runtime,
  actor: Actor,
  workspaceId: string,
  period: PlanPeriod,
): Promise<PlanUsage> {
  const prices = await readPrices();
  const { unit, starts, since } = barsOf(period, new Date());
  const request = { userId: actor.id, workspaceId, isSnapshot: true };
  return enter(database, request, async ({ records }) => {
    const rows = await records.planUsage.since(actor.id, since, unit);
    const devices = await records.devices.all();
    return planUsage.parse({
      starts: starts.map((start) => start.toISOString()),
      rows: rows.map((row) => ({
        ...row,
        start: row.start.toISOString(),
        ...costOf(row, prices?.get(row.model)),
      })),
      hasPrices: prices !== null,
      plans: devices.flatMap(({ harnesses, ...device }) =>
        harnesses.flatMap((it) =>
          it.state === "ready" && it.pays === "plan" ? [{ ...it, device }] : [],
        ),
      ),
    });
  });
}
