import { randomUUID } from "node:crypto";
import { fieldType, salesKind, usesOf } from "@company/shared";
import type { ChangeFieldSettings, FieldChoice, SalesField, SalesKind } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import type { Approvable } from "../../tools/tool.ts";
import { listOf } from "../../tools/wording.text.ts";
import { MANY, choiceCalled, fieldCalled } from "../by-name.rules.ts";
import { typeInWords } from "../sales-fields.text.ts";

const of = salesKind;
const field = z.string();
/** The changes of fields as a model names them. Few shapes, because every step sends them. */
export const fieldSettings = [
  z.object({
    what: z.literal("addField"),
    of,
    name: z.string(),
    type: fieldType,
    choices: z.array(z.string()).optional(),
  }),
  z.object({ what: z.literal("orderFields"), of, fields: z.array(field) }),
  z.object({ what: z.literal("orderChoices"), of, field, choices: z.array(z.string()) }),
  z.object({
    what: z.enum(["renameField", "deleteField", "addChoice", "renameChoice", "deleteChoice"]),
    of,
    field,
    choice: z.string().optional(),
    to: z.string().optional(),
  }),
] as const;
type GivenFieldSettings = z.output<(typeof fieldSettings)[number]>;

const idsOf = (rows: Array<{ id: string }>) => rows.map(({ id }) => id);
/** What was found for all these names, or why one is not there. */
function allCalled<Row extends object>(names: Array<string>, find: (name: string) => Row | string) {
  const found: Array<Row> = [];
  for (const name of names) {
    const row = find(name);
    if (typeof row === "string") {
      return row;
    }
    found.push(row);
  }
  return found;
}

const NO_NAME = "It needs to, the new name.";
/** The same change by IDs, or why a field or a choice is not there. */
export function fieldChangeOf(
  given: GivenFieldSettings,
  fields: Array<SalesField>,
): ChangeFieldSettings | string {
  if (given.what === "addField") {
    const { what: change, of: kind, name, type, choices = [] } = given;
    const id = randomUUID();
    const named = choices.map((choice) => ({ id: randomUUID(), name: choice }));
    return { change, id, kind, name, type, choices: named };
  }
  if (given.what === "orderFields") {
    const to = allCalled(given.fields, (name) => fieldCalled(fields, given.of, name));
    const from = idsOf(fields.filter(({ kind }) => kind === given.of));
    return typeof to === "string"
      ? to
      : { change: given.what, kind: given.of, from, to: idsOf(to) };
  }
  const found = fieldCalled(fields, given.of, given.field);
  if (typeof found === "string") {
    return found;
  }
  const { id: fieldId, name, type, choices } = found;
  if (given.what === "deleteField") {
    return given.choice === undefined
      ? { change: given.what, id: fieldId }
      : "deleteField deletes the whole field. deleteChoice deletes one choice of it.";
  }
  if (given.what === "renameField") {
    return given.to === undefined
      ? NO_NAME
      : { change: given.what, id: fieldId, from: name, to: given.to };
  }
  if (type !== "choice") {
    return `${name} is a ${type}, and only a choice has choices.`;
  }
  if (given.what === "orderChoices") {
    const to = allCalled(given.choices, (choice) => choiceCalled(found, choice));
    return typeof to === "string"
      ? to
      : { change: given.what, fieldId, from: idsOf(choices), to: idsOf(to) };
  }
  if (given.choice === undefined) {
    return `${given.what} needs choice, the name of the choice.`;
  }
  if (given.what === "addChoice") {
    return { change: given.what, fieldId, id: randomUUID(), name: given.choice };
  }
  const choice = choiceCalled(found, given.choice);
  if (typeof choice === "string") {
    return choice;
  }
  if (given.what === "deleteChoice") {
    return { change: given.what, fieldId, id: choice.id };
  }
  return given.to === undefined
    ? NO_NAME
    : { change: given.what, fieldId, id: choice.id, from: choice.name, to: given.to };
}

export interface FieldCard extends Pick<Approvable, "title" | "content"> {
  kind: SalesKind;
  /** The fields and choices that the call names by name. */
  ids: Array<string>;
}
const card = (
  kind: SalesKind,
  title: string,
  [name, value]: [string, string],
  ids: Array<string>,
): FieldCard => ({
  title,
  content: { kind: "fields", fields: [{ name, value }] },
  kind,
  ids,
});
const inOrder = (rows: Array<{ id: string; name: string }>, ids: Array<string>) =>
  ids.map((one) => rows.find((row) => row.id === one)?.name ?? "").join(", ");
/** What people see before they decide. */
export async function fieldCardOf(
  { fields: records }: WorkspaceRecords,
  data: ChangeFieldSettings,
  fields: Array<SalesField>,
): Promise<FieldCard> {
  if (data.change === "addField") {
    const { kind, name } = data;
    return card(kind, `Add the field “${name}” to ${MANY[kind]}`, ["Type", typeInWords(data)], []);
  }
  if (data.change === "orderFields") {
    const { kind, to } = data;
    return card(kind, `Order the fields of ${MANY[kind]}`, ["Fields", inOrder(fields, to)], to);
  }
  const id = "fieldId" in data ? data.fieldId : data.id;
  const field = fields.find((it) => it.id === id);
  if (!field) {
    throw new Error("The field was there a moment ago");
  }
  const { kind, choices } = field;
  const whose = `“${field.name}” of ${MANY[kind]}`;
  const usedBy = async (choice: FieldChoice | null): Promise<[string, string]> => {
    const { count, inTrash } = usesOf(await records.uses(field), choice);
    const uses = inTrash === 0 ? String(count) : `${count}, and ${inTrash} in Trash`;
    return ["Used by", count + inTrash === 0 ? "None" : `${uses}. Their values go too.`];
  };
  switch (data.change) {
    case "renameField":
      return card(kind, `Rename the field ${whose}`, ["Name", `${data.from} → ${data.to}`], [id]);
    case "deleteField":
      return card(kind, `Delete the field ${whose}`, await usedBy(null), [id]);
    case "addChoice":
      return card(kind, `Add a choice to ${whose}`, ["Choice", data.name], [id]);
    case "renameChoice":
      return card(
        kind,
        `Rename a choice of ${whose}`,
        ["Choice", `${data.from} → ${data.to}`],
        [id, data.id],
      );
    case "orderChoices":
      return card(
        kind,
        `Order the choices of ${whose}`,
        ["Choices", inOrder(choices, data.to)],
        [id, ...data.to],
      );
    case "deleteChoice": {
      const choice = choices.find((it) => it.id === data.id) ?? null;
      const title = `Delete the choice “${choice?.name ?? data.id}” of ${whose}`;
      return card(kind, title, await usedBy(choice), [id, data.id]);
    }
  }
}

/** What there is after a change. */
export function fieldsInWords(kind: SalesKind, fields: Array<SalesField>): string {
  const own = fields.filter((field) => field.kind === kind);
  return own.length === 0
    ? `There are no more fields of ${MANY[kind]}.`
    : `The fields of ${MANY[kind]} are ${listOf(
        own.map(
          ({ name, type, choices }) =>
            `${name} (${type === "choice" ? choices.map((choice) => choice.name).join(", ") : type})`,
        ),
      )}.`;
}
