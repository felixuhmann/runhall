import { dayAfter, isOpen, renewalName, sawOf } from "@company/shared";
import type {
  CloseDealInput,
  CreateDealInput,
  Deal,
  Losing,
  ProjectName,
  StartRenewalInput,
  Winning,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import { planCompanyChange, saveCompanyChange } from "../customers/companies.service.ts";
import { alone, checkOwner } from "../customers/customers.service.ts";
import { plannedChange, savePlannedChange } from "../issues/change.service.ts";
import type { IssueRow } from "../issues/issues.service.ts";
import { createWithHome } from "../projects/projects.service.ts";
import type { DealEvent, DealRow, DealValues } from "./deals.schemas.ts";
import { addDeal, describeDeal, liveDeal, todayAt } from "./deals.service.ts";
import { joinProject, projectFor } from "./project.service.ts";

interface Target {
  workspaceId: string;
  id: string;
}

/**
 * Refuses an end that cannot be, or one that writes over what somebody changed since. It writes
 * nothing. Needs the workspace alone.
 */
export async function checkClosing(
  records: WorkspaceRecords,
  row: DealRow,
  input: Winning | Losing,
): Promise<void> {
  if (row.state !== "open") {
    throw new Problem("changed_elsewhere");
  }
  if (input.on > (await todayAt(records))) {
    throw new Problem("invalid");
  }
  if (input.to === "won") {
    const now = sawOf(row);
    const { saw, project } = input;
    for (const property of ["once", "monthly", "startsOn", "endsOn"] as const) {
      differs(now[property], saw[property], input[property]);
    }
    differs(now.projectId, saw.projectId, project.kind === "none" ? null : project.id);
  }
  if (input.to === "won" && input.project.kind === "new") {
    await checkOwner(records, input.project.leadId);
  }
  if (input.to === "won" && input.project.kind === "known") {
    await projectFor(records, row, input.project.id);
  }
}

/** The project that a won deal gets, with what goes along. */
async function projectOf(
  records: WorkspaceRecords,
  by: Signer,
  row: DealRow,
  { project, startsOn }: Winning,
): Promise<ProjectName | null> {
  if (project.kind === "none") {
    return null;
  }
  const { deals, projects } = records;
  const { id, withLinks } = project;
  if (project.kind === "new") {
    const { name, leadId, targetOn, withDescription } = project;
    await createWithHome(
      records,
      by,
      "project",
      {
        id,
        name,
        summary: null,
        leadId,
        status: "planned",
        startOn: startsOn,
        targetOn,
        companyId: row.company.id,
      },
      withDescription ? row.description : "",
    );
  }
  if (withLinks) {
    for (const link of await deals.links(row.id)) {
      const { home, links } = await projects.links(id);
      const isHome = link.kind === "page" && link.pageId === home?.id;
      const isThere = links.some((it) =>
        it.kind === "page"
          ? link.kind === "page" && it.pageId === link.pageId
          : link.kind === "web" && it.url === link.url,
      );
      if (!isHome && !isThere) {
        const { id: _, ...to } = link;
        await projects.addLink(id, to.kind === "page" ? { kind: "page", pageId: to.pageId } : to);
      }
    }
  }
  return projectFor(records, row, id);
}

/** A follow-up that is work of the project is none of the deal any more. */
const movedTo = ({ assignment }: IssueRow, projectId: string | null) => ({
  dealId: null,
  ...(projectId !== null &&
    assignment?.projectId !== projectId && { assignment: { projectId, milestoneId: null } }),
});
const THEN = { done: { status: "done" }, cancel: { status: "canceled" } } as const;

/** Leaves alone what someone closed, moved or deleted meanwhile. */
async function settleFollowUps(
  records: WorkspaceRecords,
  by: Signer,
  dealId: string,
  followUps: (Winning | Losing)["followUps"],
  projectId: string | null,
) {
  const { issues } = records;
  for (const { number, then } of followUps) {
    await issues.lock(number);
    const issue = await issues.find({ number });
    if (issue && !issue.trashedAt && issue.dealId === dealId && isOpen(issue.status)) {
      const wished = then === "move" ? movedTo(issue, projectId) : THEN[then];
      await savePlannedChange(records, by, await plannedChange(records, issue, wished));
    }
  }
}

async function win(records: WorkspaceRecords, by: Signer, row: DealRow, input: Winning) {
  const { companies, deals, salesActivity } = records;
  const { id: request, on, once, monthly, startsOn, endsOn, customerFrom } = input;
  const project = await projectOf(records, by, row, input);
  await joinProject(records, by, row, project?.id ?? null);
  await settleFollowUps(records, by, row.id, input.followUps, project?.id ?? null);
  if (customerFrom) {
    const company = await companies.find(row.company.id);
    const plan =
      company &&
      (await planCompanyChange(records, company, {
        property: "relationship",
        from: customerFrom,
        to: "customer",
      }));
    if (plan) {
      await saveCompanyChange(records, by, plan);
    }
  }
  const events: Array<DealEvent> = [];
  if (once !== row.once) {
    events.push({ kind: "once", detail: { from: row.once, to: once } });
  }
  if (monthly !== row.monthly) {
    events.push({ kind: "monthly", detail: { from: row.monthly, to: monthly } });
  }
  if (row.project && row.project.id !== project?.id) {
    events.push({ kind: "project", detail: { from: row.project, to: project } });
  }
  for (const event of events) {
    await deals.record(by, row.id, event);
  }
  await deals.change(row.id, {
    state: "won",
    closedOn: on,
    once,
    monthly,
    startsOn,
    endsOn,
    projectId: project?.id ?? null,
  });
  const leadId = input.project.kind === "new" ? input.project.leadId : null;
  const about = { kind: "deal", id: row.id } as const;
  const position = await salesActivity.nextNews(about);
  const detail = { on, once, monthly, startsOn, endsOn, project, leadId };
  await deals.record(by, row.id, { kind: "won", detail }, { position, id: request });
  if (leadId !== null) {
    await salesActivity.follow(about, [leadId], position - 1);
  }
}

async function lose(records: WorkspaceRecords, by: Signer, row: DealRow, input: Losing) {
  const { deals, salesActivity } = records;
  const { id: request, on, reason, note } = input;
  await settleFollowUps(records, by, row.id, input.followUps, null);
  await deals.change(row.id, {
    state: "lost",
    closedOn: on,
    lostReason: reason,
    lostNote: note,
  });
  const position = await salesActivity.nextNews({ kind: "deal", id: row.id });
  const detail = { on, once: row.once, monthly: row.monthly, reason, note };
  await deals.record(by, row.id, { kind: "lost", detail }, { position, id: request });
}

/** The project stays and is still linked, and so do the days from which it runs. */
async function reopen(records: WorkspaceRecords, by: Signer, row: DealRow, request: string) {
  const { deals } = records;
  const values: Partial<DealValues> = {
    state: "open",
    closedOn: null,
    lostReason: null,
    lostNote: null,
  };
  // Someone who left keeps closed deals. One that opens again needs somebody who is there.
  if (row.owner && !(await records.members.find(row.owner.userId))) {
    values.ownerId = null;
    await deals.record(by, row.id, { kind: "owner_left", detail: { userId: row.owner.userId } });
  }
  await deals.change(row.id, values);
  await deals.record(by, row.id, { kind: "reopened", detail: {} }, { id: request });
}

/**
 * Wins, loses or reopens a deal with all that goes along. Needs the workspace alone, so that of two
 * people who win at once the second one finds it won. A repeated request changes nothing.
 */
export async function setClosed(
  records: WorkspaceRecords,
  by: Signer,
  id: string,
  input: CloseDealInput,
): Promise<void> {
  const row = await liveDeal(records, id);
  const known = await records.deals.event(input.id);
  if (known) {
    if (known.dealId !== id) {
      throw new Problem("already_created");
    }
    return;
  }
  if (input.to === "open") {
    if (row.state !== "open") {
      await reopen(records, by, row, input.id);
    }
    return;
  }
  await checkClosing(records, row, input);
  await (input.to === "won" ? win(records, by, row, input) : lose(records, by, row, input));
}

export const closeDeal = (
  { database }: Runtime,
  actor: Actor,
  { workspaceId, id }: Target,
  input: CloseDealInput,
): Promise<Deal> =>
  enter(database, alone(actor, workspaceId), async ({ records }) => {
    await setClosed(records, byPerson(actor), id, input);
    return describeDeal(records, id, actor);
  });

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
