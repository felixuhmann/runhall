import { randomUUID } from "node:crypto";
import {
  IMPORT_COLUMN_LIMIT,
  IMPORT_DAYS,
  IMPORT_ROW_LIMIT,
  IMPORT_SIZE_LIMIT,
  can,
  currency,
  readCsv,
} from "@company/shared";
import type {
  CsvTable,
  ImportInput,
  ImportPreview,
  PreviewImportInput,
  SalesImport,
  SalesImportDetail,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import { byPerson } from "../../database/actors.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { alone, together } from "../customers/customers.service.ts";
import { todayAt } from "../deals/deals.service.ts";
import { daysLeft } from "../workspaces/trash.rules.ts";
import { planImport } from "./sales-import.rules.ts";
import type { ImportChoice, ImportPlan } from "./sales-import.rules.ts";
import { inFull } from "./sales-import.text.ts";
import type { ImportWorld } from "./subjects.rules.ts";

interface Target {
  workspaceId: string;
  importId: string;
}
interface Table extends CsvTable {
  file: string;
}

const unreadable = (detail: string) => new Problem("file_unreadable", { detail });
/** The table in a file that whoever acts can see. */
export async function tableIn({ files }: WorkspaceRecords, fileId: string): Promise<Table> {
  const file = await files.find(fileId);
  if (!file) {
    throw new Problem("file_gone");
  }
  if (file.size > IMPORT_SIZE_LIMIT) {
    throw unreadable(`This file is larger than ${IMPORT_SIZE_LIMIT / 1_000_000} MB.`);
  }
  const content = await files.content(fileId);
  const table = readCsv(content ?? new Uint8Array());
  if (typeof table === "string") {
    throw unreadable(table);
  }
  if (table.rows.length > IMPORT_ROW_LIMIT) {
    throw unreadable(
      `This file has ${inFull(table.rows.length)} rows. Import ${inFull(IMPORT_ROW_LIMIT)} at a time.`,
    );
  }
  if (table.header.length > IMPORT_COLUMN_LIMIT) {
    throw unreadable(`This file has more than ${IMPORT_COLUMN_LIMIT} columns.`);
  }
  return { ...table, file: file.name };
}

async function worldOf(
  records: WorkspaceRecords,
  kind: ImportChoice["kind"],
): Promise<ImportWorld> {
  const workspace = await records.workspaces.find();
  return {
    currency: currency.parse(workspace?.currency),
    members: (await records.members.list()).map(({ userId, user }) => ({ id: userId, ...user })),
    labels: await records.labels.all(),
    stages: await records.stages.all(),
    fields: await records.fields.all(),
    companies: await records.imports.companies(),
    contacts: kind === "company" ? [] : await records.imports.contacts(),
    deals: kind === "deal" ? await records.imports.deals() : [],
  };
}
/** What an import would do now. It writes nothing. */
export async function planOf(
  records: WorkspaceRecords,
  table: CsvTable,
  choice: ImportChoice,
): Promise<ImportPlan> {
  const plan = planImport(table, choice, await worldOf(records, choice.kind), randomUUID);
  if (!plan) {
    throw new Problem("invalid");
  }
  return plan;
}

export const previewImport = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { fileId, ...choice }: PreviewImportInput,
): Promise<ImportPreview> =>
  enter(database, together(actor, workspaceId), async ({ records }) => {
    const { file, ...table } = await tableIn(records, fileId);
    return { file, ...(await planOf(records, table, choice)).preview };
  });

type Row = NonNullable<Awaited<ReturnType<WorkspaceRecords["imports"]["find"]>>>;
const toImport = ({ createdAt, undoneAt, ...row }: Row): SalesImport => ({
  ...row,
  at: createdAt.toISOString(),
  isUndone: undoneAt !== null,
  daysLeft: Math.min(IMPORT_DAYS, daysLeft(createdAt)),
});
export async function describeImport(
  { imports }: WorkspaceRecords,
  id: string,
): Promise<SalesImportDetail> {
  const row = await imports.find(id);
  if (!row) {
    throw new Problem("not_found");
  }
  return {
    ...toImport(row),
    changed: await imports.changed(id),
    fields: await imports.fields(id),
  };
}

/** Needs the workspace alone and the plan as it is then. */
export async function savePlan(
  records: WorkspaceRecords,
  by: Signer,
  { id, kind, file }: { id: string; kind: ImportChoice["kind"]; file: string },
  { preview, subjects, fields: made }: ImportPlan,
) {
  const { imports, fields } = records;
  for (const field of made) {
    await fields.add(field);
  }
  const { newCount, knownCount, leftOutCount, companyCount } = preview;
  await imports.save(
    by,
    {
      id,
      kind,
      file,
      newCount,
      knownCount,
      leftOutCount,
      companyCount,
      fieldIds: made.map((field) => field.id),
      today: await todayAt(records),
    },
    subjects,
  );
}

export async function importSales(
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  { id, fileId, ...choice }: ImportInput,
): Promise<SalesImportDetail> {
  // Reading takes a while, so it comes before the lock.
  const table = await enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.imports.find(id)) ? null : tableIn(records, fileId),
  );
  if (table) {
    await enter(database, alone(actor, workspaceId), async ({ records, role }) => {
      if (await records.imports.find(id)) {
        return;
      }
      await records.imports.purge();
      const plan = await planOf(records, table, choice);
      if (plan.fields.length > 0 && !can(role, "workspace.edit")) {
        throw new Problem("forbidden");
      }
      await savePlan(records, byPerson(actor), { id, kind: choice.kind, file: table.file }, plan);
    });
  }
  return readImport({ database }, actor, { workspaceId, importId: id });
}

export const listImports = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<SalesImport>> =>
  enter(database, { userId: actor.id, workspaceId }, async ({ records }) =>
    (await records.imports.all()).map(toImport),
  );
export const readImport = (
  { database }: Pick<Runtime, "database">,
  actor: Actor,
  { workspaceId, importId }: Target,
): Promise<SalesImportDetail> =>
  enter(database, together(actor, workspaceId), ({ records }) => describeImport(records, importId));
/** Doing it twice changes nothing the second time. */
export async function undoImport(
  { database }: Pick<Runtime, "database">,
  actor: Actor,
  target: Target,
): Promise<SalesImportDetail> {
  await enter(database, alone(actor, target.workspaceId), ({ records }) =>
    records.imports.undo(target.importId),
  );
  return readImport({ database }, actor, target);
}
