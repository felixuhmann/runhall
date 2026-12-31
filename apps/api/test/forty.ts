import { randomUUID } from "node:crypto";
import { inScope } from "@company/db";
import { endpoints, monthAfter, todayIn } from "@company/shared";
import { FORTY } from "../../../packages/shared/test/forty-deals.ts";
import { db } from "./harness.ts";
import type { Person } from "./harness.ts";

const cents = (amount: number | null) => (amount === null ? null : Math.round(amount * 100));
const at = (on: string | undefined) => (on === undefined ? null : new Date(on));

function known<Value>(value: Value | undefined): Value {
  if (value === undefined) {
    throw new Error("One of the forty names something that is not there");
  }
  return value;
}

/** Writes the forty deals past the API, which gives every deal the day of today as its first. */
export async function addForty(
  author: Person,
  workspaceId: string,
  owners: Record<string, string>,
) {
  const companyId = randomUUID();
  await author.ask(
    endpoints.createCompany,
    { workspaceId },
    {
      id: companyId,
      name: "Northstar",
      website: null,
      about: null,
      relationship: "customer",
      ownerId: null,
      labelIds: [],
    },
  );
  const { stages } = await author.ask(endpoints.deals, { workspaceId }, null);
  const ids = new Map(FORTY.map(({ name }) => [name, randomUUID()]));
  const idOf = (name: string) => known(ids.get(name));
  const today = todayIn("UTC", new Date());
  await inScope(db, { userId: author.id, workspaceId }, (tx) =>
    tx.deal.createMany({
      data: FORTY.map((it) => ({
        workspaceId,
        id: idOf(it.name),
        name: it.name,
        description: "",
        companyId,
        stageId: known(stages[0]).id,
        ownerId: it.owner && known(owners[it.owner]),
        once: cents(it.once),
        monthly: cents(it.monthly),
        source: it.source,
        addedOn: new Date(it.addedOn),
        state: it.closedOn === undefined ? "open" : it.lost ? "lost" : "won",
        closedOn: at(it.closedOn),
        lostReason: it.lost ?? null,
        renewsId: it.renews === undefined ? null : idOf(it.renews),
        closesOn:
          typeof it.closesIn === "number" ? new Date(`${monthAfter(today, it.closesIn)}-28`) : null,
      })),
    }),
  );
  return { companyId, idOf };
}
