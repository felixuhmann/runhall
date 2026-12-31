import { dayAfter, renewalName } from "@company/shared";
import type { CreateDealInput, Deal, StartRenewalInput } from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { alone } from "../customers/customers.service.ts";
import type { Target } from "./closing.service.ts";
import type { DealRow } from "./deals.schemas.ts";
import { addDeal, describeDeal, liveDeal } from "./deals.service.ts";

/** What a renewal begins with. It writes nothing. */
export async function renewalInput(
  records: WorkspaceRecords,
  row: DealRow,
  id: string,
): Promise<{ input: CreateDealInput; startsOn: string }> {
  const { contacts, stages } = records;
  const [stage] = await stages.all();
  if (row.state !== "won" || row.endsOn === null || !stage) {
    throw new Problem("invalid");
  }
  const { once, monthly, owner, company, mainContact, endsOn } = row;
  const startsOn = dayAfter(endsOn, 1);
  const others = (await contacts.ofDeal(row.id)).map((contact) => contact.id);
  return {
    input: {
      id,
      name: renewalName(row.name, startsOn),
      description: "",
      companyId: company.id,
      stageId: stage.id,
      ownerId: owner && (await records.members.find(owner.userId)) ? owner.userId : null,
      once,
      monthly,
      closesOn: endsOn,
      source: "existing_customer",
      sentById: null,
      contactIds: [...new Set([...(mainContact ? [mainContact.id] : []), ...others])],
      labelIds: [],
    },
    startsOn,
  };
}

/** Makes the deal that carries a won one on. Needs the workspace alone. */
export async function addRenewal(
  records: WorkspaceRecords,
  by: Signer,
  row: DealRow,
  { input, startsOn }: Awaited<ReturnType<typeof renewalInput>>,
) {
  const { deals, projects } = records;
  const projectId = row.project?.id ?? null;
  await deals.releaseRenewal(row.id);
  await addDeal(records, by, input, { projectId, renewsId: row.id, startsOn });
  const deal = { id: input.id, name: input.name };
  await deals.record(by, row.id, { kind: "renewal", detail: { deal } });
  if (projectId !== null) {
    await projects.record(by, projectId, { kind: "deal", detail: { deal, added: true } });
  }
}

/** Gives the renewal that is there already, so that nobody starts a second one. */
export const renewDeal = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
  { id: renewalId }: StartRenewalInput,
): Promise<Deal> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    const row = await liveDeal(records, id);
    if (row.renewal) {
      return describeDeal(records, row.renewal.id, actor);
    }
    await addRenewal(records, byPerson(actor), row, await renewalInput(records, row, renewalId));
    return describeDeal(records, renewalId, actor);
  });
