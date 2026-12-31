import { valueIn } from "@company/shared";
import type {
  ChangeFieldInput,
  ChangeFieldSettings,
  FieldChange,
  FieldValue,
  FieldValues,
  SalesField,
  SalesKind,
} from "@company/shared";
import type { Actor, Runtime } from "../../app/runtime.ts";
import type { Signer } from "../../database/actors.ts";
import { enter } from "../../database/gate.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { differs, isMoved } from "../../platform/changes.ts";
import { Problem } from "../../platform/problem.ts";
import type { NamedValue } from "./by-name.rules.ts";

export const listFields = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
): Promise<Array<SalesField>> =>
  enter(database, { userId: actor.id, workspaceId }, ({ records }) => records.fields.all());

export const countFieldUses = (
  { database }: Runtime,
  actor: Actor,
  workspaceId: string,
  fieldId: string,
) =>
  enter(database, { userId: actor.id, workspaceId }, async ({ records: { fields } }) => {
    const field = (await fields.all()).find(({ id }) => id === fieldId);
    if (!field) {
      throw new Problem("not_found");
    }
    return fields.uses(field);
  });

export interface FieldPlan {
  field: SalesField;
  to: FieldValue | null;
  event: { kind: "field"; detail: FieldChange };
}
/**
 * What it takes to change a value of a company, contact or deal, or null when it is so already. A
 * choice says its name in the activity. Needs the workspace alone.
 */
export async function planField(
  { fields }: WorkspaceRecords,
  kind: SalesKind,
  values: FieldValues,
  { fieldId, from, to }: ChangeFieldInput,
): Promise<FieldPlan | null> {
  const field = (await fields.all()).find((it) => it.id === fieldId && it.kind === kind);
  if (!field) {
    throw new Problem("invalid");
  }
  const next = to === null ? null : valueIn(field).safeParse(to).data;
  if (next === undefined) {
    throw new Problem("invalid");
  }
  const now = values[fieldId] ?? null;
  if (!differs(now, from, next)) {
    return null;
  }
  const said = (value: FieldValue | null) =>
    field.choices.find(({ id }) => id === value)?.name ?? value;
  const { id, name, type } = field;
  const detail = { field: { id, name, type }, from: said(now), to: said(next) };
  return { field, to: next, event: { kind: "field", detail } };
}

/** Of a new company, contact or deal, so its activity says nothing of them. */
export async function setValues(
  { fields }: WorkspaceRecords,
  id: string,
  values: Array<NamedValue>,
) {
  for (const { field, value } of values) {
    await fields.set(id, field, value);
  }
}

const named = <Row extends { id: string; name: string }>(
  rows: Array<Row>,
  problem: "field_exists" | "choice_exists",
) => ({
  find: (id: string) => {
    const row = rows.find((it) => it.id === id);
    if (!row) {
      throw new Problem("not_found");
    }
    return row;
  },
  check: (id: string, name: string) => {
    if (rows.some((it) => it.id !== id && it.name.toLowerCase() === name.toLowerCase())) {
      throw new Problem(problem);
    }
  },
});
/** As `planSalesSettings`, for the fields. */
export async function planFieldSettings(
  { fields }: WorkspaceRecords,
  input: ChangeFieldSettings,
): Promise<((by: Signer) => Promise<void>) | null> {
  const all = await fields.all();
  const same = (kind: SalesKind) => all.filter((it) => it.kind === kind);
  const byName = named(all, "field_exists");
  switch (input.change) {
    case "addField": {
      const { change: _, ...field } = input;
      if (all.some(({ id }) => id === field.id)) {
        return null;
      }
      named(same(field.kind), "field_exists").check(field.id, field.name);
      if ((field.type === "choice") !== field.choices.length > 0) {
        throw new Problem("invalid");
      }
      for (const { id, name } of field.choices) {
        named(field.choices, "choice_exists").check(id, name);
      }
      return () => fields.add(field);
    }
    case "renameField": {
      const { kind, name } = byName.find(input.id);
      if (!differs(name, input.from, input.to)) {
        return null;
      }
      named(same(kind), "field_exists").check(input.id, input.to);
      return () => fields.rename(input.id, input.to);
    }
    case "orderFields":
      return isMoved(same(input.kind), input.from, input.to) ? () => fields.order(input.to) : null;
    case "deleteField": {
      const field = all.find(({ id }) => id === input.id);
      return field ? (by) => fields.remove(by, field, null) : null;
    }
    case "addChoice": {
      const { type, choices } = byName.find(input.fieldId);
      if (choices.some(({ id }) => id === input.id)) {
        return null;
      }
      if (type !== "choice") {
        throw new Problem("invalid");
      }
      named(choices, "choice_exists").check(input.id, input.name);
      return () => fields.addChoice(input.fieldId, input);
    }
    case "renameChoice": {
      const choices = named(byName.find(input.fieldId).choices, "choice_exists");
      if (!differs(choices.find(input.id).name, input.from, input.to)) {
        return null;
      }
      choices.check(input.id, input.to);
      return () => fields.renameChoice(input.fieldId, input.id, input.to);
    }
    case "orderChoices":
      return isMoved(byName.find(input.fieldId).choices, input.from, input.to)
        ? () => fields.orderChoices(input.fieldId, input.to)
        : null;
    case "deleteChoice": {
      const field = all.find(({ id }) => id === input.fieldId);
      const choice = field?.choices.find(({ id }) => id === input.id);
      return field && choice ? (by) => fields.remove(by, field, choice) : null;
    }
  }
}
